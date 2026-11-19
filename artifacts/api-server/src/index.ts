import app from "./app";
import { logger } from "./lib/logger";
import { verifyRateLimitStore } from "./lib/rateLimit";
import { startSender } from "./domain/sender";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function start() {
  // Production fails closed if the shared table or database is unavailable.
  await verifyRateLimitStore();
  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port }, "Server listening");
    startSender();
  });
}

start().catch(err => {
  logger.error({ err }, "Required shared rate-limit store is unavailable");
  process.exit(1);
});
