import { logger } from "../lib/logger";
import { inWorkspaceById, workspacesWithQueue } from "./workspace-store";
import { claimNext, finishSend, type Outgoing } from "./sending";
import { sendFromMailbox } from "./mailbox";

/** Sends at most one email per workspace per call. */
export async function sendNextFor(workspaceId: string, send: (o: Outgoing) => Promise<void> = o => sendFromMailbox(workspaceId, o).then(() => undefined)): Promise<string> {
  const claim = await inWorkspaceById(workspaceId, doc => claimNext(doc));
  if (!claim) return "nothing queued";
  if ("wait" in claim) return claim.wait;
  let error: string | undefined;
  try { await send(claim); } catch (e) { error = e instanceof Error ? e.message : "send failed"; }
  await inWorkspaceById(workspaceId, doc => finishSend(doc, claim, error));
  return error ? `failed: ${error}` : "sent";
}

export function startSender() {
  if (process.env["DISABLE_SENDER"] === "1") return;
  const tick = async () => {
    try { for (const id of await workspacesWithQueue()) logger.info({ result: await sendNextFor(id) }, "sender tick"); }
    catch (err) { logger.error({ err }, "sender tick failed"); }
    setTimeout(tick, 60_000 + Math.floor(Math.random() * 60_000));
  };
  setTimeout(tick, 30_000);
}
