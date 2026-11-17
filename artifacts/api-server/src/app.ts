import express, { type Express, type ErrorRequestHandler } from "express";
import path from "node:path";
import helmet from "helmet";
import { ZodError } from "zod";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import { rateLimit } from "express-rate-limit";
import pinoHttp from "pino-http";
import router from "./routes";
import authRouter, { localSession } from "./routes/auth";
import { authProvider } from "./lib/auth";
import { logger } from "./lib/logger";
import { CLERK_PROXY_PATH, clerkProxyMiddleware, getClerkProxyHost } from "./middlewares/clerkProxyMiddleware";
import { protectWrites, trustedProxySetting } from "./middlewares/security";
import { DomainError } from "./domain/model";
import { rateLimitStore } from "./lib/rateLimit";

const app: Express = express();
app.disable("x-powered-by");
app.set("trust proxy", trustedProxySetting());

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, frameguard: false }));
if (process.env.NODE_ENV === "production" && process.env.SERVE_WEB === "true") {
  const authOrigin = process.env.AUTH_FRONTEND_ORIGIN;
  if (authOrigin && new URL(authOrigin).protocol !== "https:") throw new Error("AUTH_FRONTEND_ORIGIN must use HTTPS.");
  const authSources = authOrigin ? [authOrigin] : [];
  app.use(helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://challenges.cloudflare.com", ...authSources],
      connectSrc: ["'self'", ...authSources],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "https://img.clerk.com", ...authSources],
      frameSrc: ["'self'", "https://challenges.cloudflare.com", ...authSources],
      frameAncestors: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      upgradeInsecureRequests: [],
    },
  }));
}
const provider = authProvider();
if (provider === "clerk") app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
app.use("/api", rateLimit({
  windowMs: 60000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  store: rateLimitStore("api"),
  message: { error: "Too many requests. Wait a minute before retrying." },
}));
app.use(express.json({ limit: "1200kb" }));
if (provider === "clerk") {
  app.use(clerkMiddleware(req => ({
    publishableKey: publishableKeyFromHost(getClerkProxyHost(req) ?? "", process.env.CLERK_PUBLISHABLE_KEY),
  })));
} else {
  app.use("/api", ...localSession);
}
app.use("/api", protectWrites);
if (provider === "local") app.use("/api", authRouter);
app.use("/api", router);
app.use("/api", (_req, res) => { res.status(404).json({ error: "API route not found. Live sending and billing are not available." }); });
// Generic/VPS production serving: nginx may serve the same public directory instead.
if (process.env.SERVE_WEB === "true") {
  const publicDir = path.resolve(process.env.PUBLIC_DIR || "artifacts/dgt-lead-engine/dist/public");
  app.use(express.static(publicDir));
  app.get("/{*splat}", (_req, res) => { res.sendFile(path.join(publicDir, "index.html")); });
}
const errors: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) { res.status(400).json({ error: "Check your fields: " + err.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ").slice(0, 1000) }); return; }
  if (err instanceof DomainError) { res.status(err.status).json({ error: err.message }); return; }
  if (err?.type === "entity.too.large") { res.status(413).json({ error: "File too large. Import at most 1 MB of CSV and 1,000 rows at a time." }); return; }
  if (err instanceof SyntaxError) { res.status(400).json({ error: "Request could not be read. Check the input format." }); return; }
  req.log.error({ name: err?.name, code: err?.code }, "Request failed");
  res.status(500).json({ error: "The request could not be completed. Please retry. If it continues, ask the workspace owner to check the service." });
};
app.use(errors);

export default app;
