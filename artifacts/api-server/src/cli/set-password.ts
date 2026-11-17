// Owner recovery tool for AUTH_PROVIDER=local. No email reset exists, so the owner resets passwords here.
// Usage: DGT_NEW_PASSWORD='a-new-long-password' pnpm --filter @workspace/api-server run auth:set-password -- --email=person@example.com
import { pool } from "@workspace/db";
import { setPassword } from "../domain/local-auth";

const email = process.argv.find(a => a.startsWith("--email="))?.slice("--email=".length);
const password = process.env.DGT_NEW_PASSWORD;

async function main() {
  if (!email || !password) {
    console.error("Provide --email=you@example.com and set DGT_NEW_PASSWORD in the environment (not on the command line).");
    process.exitCode = 1;
    return;
  }
  const changed = await setPassword(email, password);
  console.log(changed ? "Password changed. Existing sign-ins for that account were ended." : "No account with that email.");
  if (!changed) process.exitCode = 1;
}

main().catch(err => { console.error(err instanceof Error ? err.message : "Failed."); process.exitCode = 1; }).finally(() => pool.end());
