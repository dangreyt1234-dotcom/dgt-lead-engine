import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { setupClerkTestingToken } from "@clerk/testing/playwright";
import { pool } from "@workspace/db";

const clerkApi = "https://api.clerk.com/v1";
const testCode = "424242";
const accounts: { email: string; password: string }[] = [];

function newAccount(label: string) {
  const suffix = randomUUID().replaceAll("-", "");
  const account = {
    email: `dgt-e2e-${label}-${suffix}+clerk_test@example.com`,
    password: `${randomBytes(24).toString("base64url")}Aa1!`,
  };
  accounts.push(account);
  return account;
}

async function clerkRequest(path: string, init: RequestInit = {}) {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey?.startsWith("sk_test_")) {
    throw new Error("End-to-end cleanup requires a development Clerk secret key.");
  }
  return fetch(`${clerkApi}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      ...(init.headers ?? {}),
    },
  });
}

async function cleanupSyntheticAccounts() {
  const ids: string[] = [];
  for (const { email } of accounts) {
    const params = new URLSearchParams();
    params.append("email_address[]", email);
    const response = await clerkRequest(`/users?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`Could not find a synthetic Clerk account for cleanup (HTTP ${response.status}).`);
    }
    const users = (await response.json()) as {
      id: string;
      email_addresses: { email_address: string }[];
    }[];
    ids.push(
      ...users
        .filter((user) =>
          user.email_addresses.some(
            (address) => address.email_address.toLowerCase() === email.toLowerCase(),
          ),
        )
        .map((user) => user.id),
    );
  }

  if (ids.length) {
    await pool.query(
      `DELETE FROM dgt_workspaces
       WHERE id IN (
         SELECT workspace_id FROM dgt_memberships WHERE subject = ANY($1::text[])
       )`,
      [ids],
    );
    for (const id of ids) {
      const response = await clerkRequest(`/users/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(`Could not remove a synthetic Clerk account (HTTP ${response.status}).`);
      }
    }
    const remaining = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM dgt_memberships WHERE subject = ANY($1::text[])",
      [ids],
    );
    if (Number(remaining.rows[0]?.count ?? 0) !== 0) {
      throw new Error("Synthetic workspace records remain after end-to-end cleanup.");
    }
  }
}

async function signUpAndVerify(page: Page, account: { email: string; password: string }) {
  await setupClerkTestingToken({ page });
  await page.goto("/sign-up");
  const email = page.locator('input[name="emailAddress"]');
  const password = page.locator('input[name="password"]');
  await expect(email).toBeVisible();
  await email.fill(account.email);
  await expect(password).toBeVisible();
  await password.fill(account.password);
  const verificationReady = page.waitForResponse(
    (response) =>
      response.url().includes("prepare_verification") && response.status() === 200,
  );
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await verificationReady;
  const code = page.getByRole("textbox", { name: "Enter verification code" });
  await code.fill(testCode);
  await expect(code).toHaveValue(testCode);
  await expect(page.getByTestId("text-workspace-name")).toBeVisible();
}

async function signIn(page: Page, account: { email: string; password: string }) {
  await setupClerkTestingToken({ page });
  await page.goto("/sign-in");
  const email = page.locator('input[name="identifier"], input[name="emailAddress"]').first();
  await expect(email).toBeVisible();
  await email.fill(account.email);

  let password = page.locator('input[name="password"]');
  if (!(await password.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: /continue/i }).click();
    password = page.locator('input[name="password"]');
  }
  await expect(password).toBeVisible();
  await password.fill(account.password);
  await page.getByRole("button", { name: /continue|sign in/i }).last().click();
  await expect(page.getByTestId("text-workspace-name")).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByTestId("button-signout").click();
  await expect(page.getByTestId("link-signup")).toBeVisible();
}

async function downloadText(page: Page, testId: string) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId(testId).click(),
  ]);
  const path = await download.path();
  if (!path) throw new Error(`${testId} did not produce a downloadable file.`);
  return readFile(path, "utf8");
}

test.describe("authenticated customer journey", () => {
  test.beforeAll(() => {
    if (!process.env.CLERK_SECRET_KEY?.startsWith("sk_test_")) {
      throw new Error("Use only the development Clerk instance for this synthetic-account test.");
    }
    if (!process.env.CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_")) {
      throw new Error("Use only the development Clerk publishable key for this synthetic-account test.");
    }
  });

  test.afterAll(async () => {
    try {
      await cleanupSyntheticAccounts();
    } finally {
      await pool.end();
    }
  });

  test("verifies signup, keeps two workspaces separate, and completes import-to-export", async ({
    page,
  }) => {
    const owner = newAccount("owner");
    const secondCustomer = newAccount("second");
    const slug = randomUUID().slice(0, 8);
    const leadOne = {
      company: `Synthetic Joinery ${slug}`,
      email: `hello@joinery-${slug}.example`,
      website: `https://joinery-${slug}.example`,
    };
    const leadTwo = {
      company: `Synthetic Surveyors ${slug}`,
      email: `info@surveyors-${slug}.example`,
      website: `https://surveyors-${slug}.example`,
    };

    await signUpAndVerify(page, owner);
    await signOut(page);
    await signIn(page, owner);

    await page.goto("/business");
    await page.getByTestId("input-profile-name").fill(`Synthetic Business ${slug}`);
    await page.getByTestId("input-profile-website").fill("");
    await page.getByTestId("input-profile-location").fill("Leeds, UK");
    await page
      .getByTestId("input-profile-description")
      .fill("We provide specialist joinery and building surveying services to independent property firms.");
    await page
      .getByTestId("input-profile-services")
      .fill("Commercial joinery, fit-outs, and property condition surveys.");
    await page
      .getByTestId("input-profile-icp")
      .fill("Independent property companies that need reliable commercial fit-out partners.");
    await page.getByTestId("button-save-analyse").click();
    await expect(page.getByTestId("text-rationale")).toBeVisible();
    await expect(page.getByTestId("status-targets")).toHaveText(/unconfirmed/i);
    await expect(page.getByTestId("input-profile-website")).toHaveValue("");
    await page.getByTestId("button-confirm-targets").click();
    await expect(page.getByTestId("status-targets")).toHaveText(/confirmed/i);

    const csv = [
      "company,email,website,location,industry,sourceUrl,serviceFit,evidence,legalBasis",
      `${leadOne.company},${leadOne.email},${leadOne.website},Leeds UK,Joinery,${leadOne.website}/about,Commercial fit-out services,Public business page describes commercial joinery services,legitimate_interest_review`,
      `${leadTwo.company},${leadTwo.email},${leadTwo.website},York UK,Surveying,${leadTwo.website}/about,Property condition surveys,Public business page describes commercial property surveys,legitimate_interest_review`,
    ].join("\n");

    await page.goto("/leads");
    await page.getByTestId("tab-import").click();
    await page.getByTestId("input-csv").fill(csv);
    await page.getByTestId("button-dry-run").click();
    await expect(page.getByTestId("import-report")).toContainText("Dry run — nothing saved");
    await expect(page.getByTestId("import-stat-accepted")).toContainText("2");
    await expect(page.locator('[data-testid="import-report"] tbody tr')).toHaveCount(2);
    await expect(page.getByTestId("tab-browse")).toContainText("(0)");
    await page.getByTestId("input-import-confirm").fill("IMPORT");
    await page.getByTestId("button-confirm-import").click();
    await expect(page.getByTestId("import-report")).toContainText("Imported");
    await expect(page.getByTestId("tab-browse")).toContainText("(2)");

    await page.goto("/review");
    await page.getByRole("button", { name: new RegExp(leadOne.company) }).click();
    await expect(page.getByTestId("button-qualify")).toBeEnabled();
    await page.getByTestId("button-qualify").click();
    await expect(page.getByTestId("toggle-qualified")).toContainText("(1)");

    await page.goto("/campaigns");
    const campaignName = `Synthetic preview ${slug}`;
    await page.getByTestId("input-campaign-name").fill(campaignName);
    await page.getByTestId("input-campaign-subject").fill("A synthetic preview only");
    await page
      .getByTestId("input-campaign-body")
      .fill("This message is synthetic test content and is never sent.");
    await page.getByTestId("button-toggle-all").click();
    await page.getByTestId("button-save-campaign").click();
    await expect(page.getByTestId("text-preview-body")).toContainText(
      "This message is synthetic test content and is never sent.",
    );
    await expect(page.getByTestId("preview-eligible").locator("p").first()).toHaveText("1");
    await expect(page.getByTestId("preview-sending").locator("p").first()).toHaveText("Off");

    await page.goto("/settings");
    await page.getByTestId("input-suppress-email").fill(leadOne.email);
    await page
      .getByTestId("input-suppress-reason")
      .fill("Synthetic customer requested no contact");
    await page.getByTestId("button-add-suppression").click();
    await expect(page.getByText(leadOne.email)).toBeVisible();

    await page.goto("/campaigns");
    await page.getByRole("button", { name: new RegExp(campaignName) }).click();
    await expect(page.getByTestId("preview-eligible").locator("p").first()).toHaveText("0");
    await expect(page.getByTestId("preview-excluded").locator("p").first()).toHaveText("1");
    await expect(page.getByTestId("preview-sending").locator("p").first()).toHaveText("Off");

    await page.goto("/settings");
    const csvExport = await downloadText(page, "link-settings-export-csv");
    expect(csvExport).toContain(leadOne.company);
    expect(csvExport).toContain(leadTwo.company);
    const jsonExport = JSON.parse(
      await downloadText(page, "link-settings-export-json"),
    ) as {
      format: string;
      sendingEnabled: boolean;
      leads: { company: string; status: string }[];
    };
    expect(jsonExport.format).toBe("dgt-workspace-export");
    expect(jsonExport.sendingEnabled).toBe(false);
    expect(jsonExport.leads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ company: leadOne.company, status: "suppressed" }),
        expect.objectContaining({ company: leadTwo.company }),
      ]),
    );

    await signOut(page);
    await signUpAndVerify(page, secondCustomer);
    await expect(page.getByTestId("text-workspace-name")).toContainText("My workspace");
    await page.goto("/leads");
    await expect(page.getByTestId("tab-browse")).toContainText("(0)");
    await expect(page.getByText(leadOne.company)).toHaveCount(0);
    await expect(page.getByText(leadTwo.company)).toHaveCount(0);

    await signOut(page);
    await signIn(page, owner);
    await page.goto("/leads");
    await expect(page.getByTestId("tab-browse")).toContainText("(2)");
    await page.goto("/campaigns");
    await expect(page.getByText(`Synthetic preview ${slug}`)).toBeVisible();
  });
});
