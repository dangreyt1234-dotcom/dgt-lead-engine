import { createHash } from "node:crypto";
import { Router, type Request, type RequestHandler, type Response } from "express";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { rateLimitStore } from "../lib/rateLimit";
import { setLocalSubject } from "../lib/auth";
import {
  SESSION_COOKIE, SESSION_MAX_AGE_MS, authenticate, createSession, endSession, registerUser, userForSession,
} from "../domain/local-auth";

const CredentialsBody = z.object({ email: z.string().max(254), password: z.string().max(128) }).strict();
const tooMany = { error: "Too many attempts. Wait 15 minutes and try again." };

function setSessionCookie(req: Request, res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: req.secure, path: "/", maxAge: SESSION_MAX_AGE_MS,
  });
}

/** Resolves the signed-in user from the session cookie. Never trusts any client-supplied user ID. */
export const localSession: RequestHandler[] = [
  cookieParser(),
  async (req, _res, next) => {
    try {
      const token = req.cookies?.[SESSION_COOKIE];
      if (typeof token === "string" && token.length >= 20 && token.length <= 200) {
        const user = await userForSession(token);
        if (user) setLocalSubject(req, user.id);
      }
      next();
    } catch (err) { next(err); }
  },
];

const byIp = rateLimit({
  windowMs: 15 * 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,
  store: rateLimitStore("auth-ip"), message: tooMany,
});
const byEmail = rateLimit({
  windowMs: 15 * 60_000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false,
  store: rateLimitStore("auth-email"), message: tooMany,
  keyGenerator: req => "email:" + createHash("sha256").update(String(req.body?.email ?? "").trim().toLowerCase()).digest("hex"),
  validate: { keyGeneratorIpFallback: false },
});

const router = Router();

router.get("/auth/me", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const token = req.cookies?.[SESSION_COOKIE];
  const user = typeof token === "string" ? await userForSession(token) : undefined;
  res.json(user ? { signedIn: true, email: user.email } : { signedIn: false });
});

router.post("/auth/sign-up", byIp, byEmail, async (req, res) => {
  if (process.env.ALLOW_SIGNUP === "false") { res.status(403).json({ error: "New accounts are not being accepted right now." }); return; }
  const body = CredentialsBody.parse(req.body);
  const user = await registerUser(body.email, body.password);
  setSessionCookie(req, res, await createSession(user.id));
  res.status(201).json({ signedIn: true, email: user.email });
});

router.post("/auth/sign-in", byIp, byEmail, async (req, res) => {
  const body = CredentialsBody.parse(req.body);
  const user = await authenticate(body.email, body.password);
  setSessionCookie(req, res, await createSession(user.id));
  res.json({ signedIn: true, email: user.email });
});

router.post("/auth/sign-out", async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (typeof token === "string") await endSession(token);
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: "lax", secure: req.secure, path: "/" });
  res.json({ signedIn: false });
});

export default router;
