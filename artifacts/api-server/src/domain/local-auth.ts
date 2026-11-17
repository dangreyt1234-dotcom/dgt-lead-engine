import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { pool } from "@workspace/db";
import { DomainError } from "./model";

const SESSION_DAYS = 14;
export const SESSION_COOKIE = "dgt_session";
export const SESSION_MAX_AGE_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

function scrypt(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  const options: ScryptOptions = { N: n, r, p, maxmem: 128 * n * r * 2 };
  return new Promise((resolve, reject) => {
    scryptCb(password.normalize("NFKC"), salt, KEY_LEN, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** Salted, memory-hard hash. Parameters are stored with the hash so they can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !n || !r || !p || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"), Number(n), Number(r), Number(p));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Used to spend the same time when an email is unknown, so responses do not reveal which emails exist.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("not-a-real-password"));

export function normaliseEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length < 5 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError("Enter a valid email address.", 400);
  }
  return email;
}

export function checkPasswordStrength(value: unknown): string {
  if (typeof value !== "string") throw new DomainError("Enter a password.", 400);
  if (value.length < 10) throw new DomainError("Use a password of at least 10 characters.", 400);
  if (value.length > 128) throw new DomainError("Use a password of at most 128 characters.", 400);
  if (/^(.)\1+$/.test(value) || ["password123", "1234567890", "qwertyuiop"].includes(value.toLowerCase())) {
    throw new DomainError("Choose a less guessable password.", 400);
  }
  return value;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await pool.query(
    "INSERT INTO dgt_sessions(token_hash,user_id,expires_at) VALUES($1,$2, now() + ($3 * interval '1 millisecond'))",
    [sha256(token), userId, SESSION_MAX_AGE_MS],
  );
  // Housekeeping: expired sessions are removed whenever a new one is created.
  await pool.query("DELETE FROM dgt_sessions WHERE expires_at <= now()");
  return token;
}

export async function userForSession(token: string): Promise<{ id: string; email: string } | undefined> {
  const result = await pool.query<{ id: string; email: string }>(
    `SELECT u.id, u.email FROM dgt_sessions s JOIN dgt_users u ON u.id=s.user_id
     WHERE s.token_hash=$1 AND s.expires_at > now() AND NOT u.disabled`,
    [sha256(token)],
  );
  return result.rows[0];
}

export async function endSession(token: string): Promise<void> {
  await pool.query("DELETE FROM dgt_sessions WHERE token_hash=$1", [sha256(token)]);
}

export async function registerUser(emailInput: unknown, passwordInput: unknown): Promise<{ id: string; email: string }> {
  const email = normaliseEmail(emailInput);
  const password = checkPasswordStrength(passwordInput);
  const hash = await hashPassword(password);
  const result = await pool.query<{ id: string }>(
    "INSERT INTO dgt_users(email,password_hash) VALUES($1,$2) ON CONFLICT(email) DO NOTHING RETURNING id",
    [email, hash],
  );
  if (!result.rows[0]) throw new DomainError("Could not create the account. If you already registered, sign in instead.", 409);
  return { id: result.rows[0].id, email };
}

export async function authenticate(emailInput: unknown, passwordInput: unknown): Promise<{ id: string; email: string }> {
  const generic = new DomainError("Email or password is not correct.", 401);
  let email: string;
  try { email = normaliseEmail(emailInput); } catch { throw generic; }
  if (typeof passwordInput !== "string" || passwordInput.length > 128) throw generic;
  const result = await pool.query<{ id: string; password_hash: string; disabled: boolean }>(
    "SELECT id,password_hash,disabled FROM dgt_users WHERE email=$1", [email]);
  const row = result.rows[0];
  const ok = await verifyPassword(passwordInput, row ? row.password_hash : await getDummyHash());
  if (!row || !ok || row.disabled) throw generic;
  return { id: row.id, email };
}

export async function setPassword(emailInput: unknown, passwordInput: unknown): Promise<boolean> {
  const email = normaliseEmail(emailInput);
  const hash = await hashPassword(checkPasswordStrength(passwordInput));
  const result = await pool.query("UPDATE dgt_users SET password_hash=$1 WHERE email=$2 RETURNING id", [hash, email]);
  if (result.rows[0]) await pool.query("DELETE FROM dgt_sessions WHERE user_id=$1", [result.rows[0].id]);
  return Boolean(result.rows[0]);
}
