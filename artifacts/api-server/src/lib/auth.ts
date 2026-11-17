import { getAuth } from "@clerk/express";
import type { Request } from "express";

/**
 * AUTH_PROVIDER selects the login system:
 *   local - email/password accounts stored in the owner's PostgreSQL (portable default for self-hosting)
 *   clerk - managed Clerk (current Replit preview setup)
 * Business logic never sees the provider: it only receives a stable subject string.
 */
export type AuthProvider = "local" | "clerk";

export function authProvider(env: NodeJS.ProcessEnv = process.env): AuthProvider {
  const value = env.AUTH_PROVIDER?.trim().toLowerCase();
  if (!value || value === "clerk") return "clerk";
  if (value === "local") return "local";
  throw new Error('AUTH_PROVIDER must be "local" or "clerk".');
}

const localSubjects = new WeakMap<Request, string>();

export function setLocalSubject(req: Request, userId: string): void {
  localSubjects.set(req, `local:${userId}`);
}

/** Verified subject of the signed-in user, or undefined when signed out. */
export function subjectOf(req: Request): string | undefined {
  if (authProvider() === "local") return localSubjects.get(req);
  return getAuth(req).userId ?? undefined;
}
