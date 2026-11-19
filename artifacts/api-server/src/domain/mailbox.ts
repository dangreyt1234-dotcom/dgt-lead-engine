import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import nodemailer from "nodemailer";
import { pool } from "@workspace/db";
import type { MailboxInput, MailboxStatus } from "@workspace/api-zod";
import { DomainError } from "./model";

/** Replaceable in tests so no real network or DNS is used. */
export const deps = {
  createTransport: nodemailer.createTransport as (options: Record<string, unknown>) => { sendMail(message: Record<string, unknown>): Promise<unknown> },
  lookup: async (host: string) => (await dns.lookup(host, { all: true })).map(a => a.address),
};

export const SMTP_PORTS = [25, 465, 587, 2525];
const CODE_LIFETIME_MS = 10 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;
const HOST = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

// ---- encryption: AES-256-GCM, bound to the workspace so a copied value is useless elsewhere ----
function key(): Buffer {
  const raw = process.env["MAIL_ENCRYPTION_KEY"] ?? "";
  if (!/^[0-9a-f]{64}$/i.test(raw)) {
    throw new DomainError("Mailbox storage is not set up on this server: MAIL_ENCRYPTION_KEY is missing or not 64 hex characters.", 503);
  }
  return Buffer.from(raw, "hex");
}
export function encryptSecret(plain: string, workspaceId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(workspaceId));
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}
export function decryptSecret(stored: string, workspaceId: string): string {
  const [version, iv, tag, data] = stored.split(":");
  if (version !== "v1" || !iv || !tag || !data) throw new DomainError("The saved mailbox password is unreadable. Enter it again.", 409);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    decipher.setAAD(Buffer.from(workspaceId));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch (e) {
    if (e instanceof DomainError) throw e;
    throw new DomainError("The saved mailbox password could not be decrypted (wrong key?). Enter it again.", 409);
  }
}

// ---- only public mail servers: stops the site being used to probe your own network ----
export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number) as [number, number, number];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && c === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]!);
    if (v === "::" || v === "::1") return false;
    if (/^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith("ff")) return false;
    return true;
  }
  return false;
}
async function publicAddress(host: string): Promise<string> {
  if (!HOST.test(host) || net.isIP(host)) throw new DomainError("Enter the mail server as a name such as smtp.gmail.com.");
  let addresses: string[];
  try { addresses = await deps.lookup(host); } catch { throw new DomainError(`Could not find the mail server "${host}". Check the spelling.`, 502); }
  if (!addresses.length || addresses.some(a => !isPublicIp(a))) throw new DomainError("That mail server is not a public internet address, so it was refused.");
  return addresses[0]!;
}

type Row = { from_email: string; smtp_host: string; smtp_port: number; username: string; password_enc: string; verified_at: Date | null; code_hash: string | null; code_expires_at: Date | null; code_sent_at: Date | null };

type Q = { query: typeof pool.query };
async function load(workspaceId: string, q: Q = pool): Promise<Row | undefined> {
  const { rows } = await (q as typeof pool).query<Row>("SELECT from_email,smtp_host,smtp_port,username,password_enc,verified_at,code_hash,code_expires_at,code_sent_at FROM dgt_mailboxes WHERE workspace_id=$1", [workspaceId]);
  return rows[0];
}
function status(row: Row | undefined): MailboxStatus {
  if (!row) return { configured: false, verified: false, codePending: false };
  return {
    configured: true, fromEmail: row.from_email, smtpHost: row.smtp_host, smtpPort: row.smtp_port, username: row.username,
    verified: Boolean(row.verified_at), ...(row.verified_at ? { verifiedAt: row.verified_at.toISOString() } : {}),
    codePending: Boolean(row.code_hash && row.code_expires_at && row.code_expires_at.getTime() > Date.now()),
  };
}
export async function getMailbox(workspaceId: string, q: Q = pool) { return status(await load(workspaceId, q)); }
export async function isSenderVerified(workspaceId: string) { return Boolean((await load(workspaceId))?.verified_at); }

/** `q` must be the request transaction client: the workspace row is locked there, so a separate connection would wait forever on the foreign key. */
export async function saveMailbox(workspaceId: string, input: MailboxInput, q: Q = pool) {
  const fromEmail = input.fromEmail.trim().toLowerCase();
  const smtpHost = input.smtpHost.trim().toLowerCase();
  const username = input.username.trim();
  if (!EMAIL.test(fromEmail)) throw new DomainError("Enter a valid sender email address.");
  if (!SMTP_PORTS.includes(input.smtpPort)) throw new DomainError("Use port 465 (secure) or 587 (STARTTLS). Ports 25 and 2525 are also accepted.");
  await publicAddress(smtpHost);
  const existing = await load(workspaceId, q);
  const password = input.password?.trim();
  if (!password && !existing) throw new DomainError("Enter the mailbox password (for Gmail, an app password).");
  const enc = password ? encryptSecret(password, workspaceId) : existing!.password_enc;
  await (q as typeof pool).query(
    `INSERT INTO dgt_mailboxes(workspace_id,from_email,smtp_host,smtp_port,username,password_enc)
     VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT(workspace_id) DO UPDATE SET from_email=$2, smtp_host=$3, smtp_port=$4, username=$5, password_enc=$6,
       verified_at=NULL, code_hash=NULL, code_expires_at=NULL, code_attempts=0, code_sent_at=NULL, updated_at=now()`,
    [workspaceId, fromEmail, smtpHost, input.smtpPort, username, enc],
  );
  return getMailbox(workspaceId, q);
}
export async function deleteMailbox(workspaceId: string) {
  await pool.query("DELETE FROM dgt_mailboxes WHERE workspace_id=$1", [workspaceId]);
}

function friendlyError(e: unknown): DomainError {
  const code = (e as { code?: string })?.code ?? "";
  if (code === "EAUTH") return new DomainError("The mail server refused the username or password. For Gmail, use an app password, not your normal password.", 502);
  if (["ECONNECTION", "ESOCKET", "ETIMEDOUT", "ECONNREFUSED", "ENOTFOUND", "EDNS"].includes(code)) return new DomainError("Could not connect to the mail server. Check the server name and port, then try again.", 502);
  if (code === "ETLS" || code === "ECONNRESET") return new DomainError("The secure connection to the mail server failed. Check the port (465 or 587).", 502);
  return new DomainError("The mail server did not accept the message. Check your details and try again.", 502);
}
const codeHash = (workspaceId: string, code: string) => createHash("sha256").update(`${workspaceId}:${code}`).digest("hex");

/** Sends a 6-digit code to the owner's own sender address only. Never to any lead. */
export async function sendVerificationCode(workspaceId: string) {
  const row = await load(workspaceId);
  if (!row) throw new DomainError("Save your mailbox details first.", 409);
  if (row.code_sent_at && Date.now() - row.code_sent_at.getTime() < RESEND_AFTER_MS) {
    throw new DomainError("A code was sent less than a minute ago. Check your inbox (and spam), or wait a minute to send another.", 429);
  }
  const password = decryptSecret(row.password_enc, workspaceId);
  const address = await publicAddress(row.smtp_host);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // Stored before sending so the one-minute spacing also applies after a failed attempt.
  await pool.query("UPDATE dgt_mailboxes SET code_hash=$2, code_expires_at=$3, code_attempts=0, code_sent_at=now() WHERE workspace_id=$1",
    [workspaceId, codeHash(workspaceId, code), new Date(Date.now() + CODE_LIFETIME_MS)]);
  const transport = deps.createTransport({
    host: address, port: row.smtp_port, secure: row.smtp_port === 465, requireTLS: row.smtp_port !== 465,
    tls: { servername: row.smtp_host }, auth: { user: row.username, pass: password },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000, disableFileAccess: true, disableUrlAccess: true,
  });
  try {
    await transport.sendMail({
      from: row.from_email, to: row.from_email,
      subject: "DGT Lead Engine: your verification code",
      text: `Your verification code is ${code}\n\nIt expires in 10 minutes. Type it into DGT Lead Engine to confirm this mailbox is yours. If you did not ask for this, ignore this email.`,
    });
  } catch (e) { throw friendlyError(e); }
  return { message: `A 6-digit code was sent to ${row.from_email}. It expires in 10 minutes.` };
}

export async function verifyCode(workspaceId: string, code: string) {
  // Attempts are counted in one atomic statement, outside the request transaction, so a wrong guess is always counted.
  const { rows } = await pool.query<{ code_hash: string }>(
    `UPDATE dgt_mailboxes SET code_attempts=code_attempts+1
      WHERE workspace_id=$1 AND code_hash IS NOT NULL AND code_expires_at > now() AND code_attempts < $2
      RETURNING code_hash`, [workspaceId, MAX_CODE_ATTEMPTS]);
  if (!rows[0]) throw new DomainError("There is no active code (it expired or too many wrong tries). Send a new test email.", 409);
  const given = Buffer.from(codeHash(workspaceId, code));
  const wanted = Buffer.from(rows[0].code_hash);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) throw new DomainError("That code is not right. Check the newest email and try again.", 400);
  await pool.query("UPDATE dgt_mailboxes SET verified_at=now(), code_hash=NULL, code_expires_at=NULL, code_attempts=0 WHERE workspace_id=$1", [workspaceId]);
  return getMailbox(workspaceId);
}

/** Sends one real message through the owner's own verified mailbox. Used only by the approved sending queue. */
export async function sendFromMailbox(workspaceId: string, message: { to: string; subject: string; text: string; fromName: string; headers?: Record<string, string> }) {
  const row = await load(workspaceId);
  if (!row?.verified_at) throw new DomainError("The mailbox is not verified.", 409);
  const password = decryptSecret(row.password_enc, workspaceId);
  const address = await publicAddress(row.smtp_host);
  const transport = deps.createTransport({
    host: address, port: row.smtp_port, secure: row.smtp_port === 465, requireTLS: row.smtp_port !== 465,
    tls: { servername: row.smtp_host }, auth: { user: row.username, pass: password },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000, disableFileAccess: true, disableUrlAccess: true,
  });
  const fromName = message.fromName.replace(/["<>\r\n]/g, "").trim();
  try {
    await transport.sendMail({
      from: fromName ? `"${fromName}" <${row.from_email}>` : row.from_email, to: message.to, subject: message.subject, text: message.text,
      replyTo: row.from_email, headers: { ...message.headers, "List-Unsubscribe": `<mailto:${row.from_email}?subject=unsubscribe>` },
    });
  } catch (e) { throw friendlyError(e); }
  return row.from_email;
}
