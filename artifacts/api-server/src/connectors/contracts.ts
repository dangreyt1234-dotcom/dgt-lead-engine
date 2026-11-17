import type { LeadInput } from "@workspace/api-zod";
import { DomainError, type Document } from "../domain/model";
import { eligible } from "../domain/leads";

/** A future discovery worker must run separately and respect each source licence. */
export interface DiscoveryConnector {
  readonly name: string;
  readonly licenseUrl: string;
  readonly requestsPerMinute: number;
  search(input: { industries: string[]; keywords: string[]; regions: string[]; signal: AbortSignal }): Promise<Array<LeadInput & { retrievedAt: string }>>;
}
/** Raw imports currently stay in memory only; future attachments can use local disk or S3. */
export interface ObjectStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
}
export interface OutboundRequest { leadId: string; campaignId: string; approvalId: string }
export function outboundGate(doc: Document, request: OutboundRequest): never {
  const lead = doc.leads.find(l => l.id === request.leadId);
  if (!lead || !eligible(lead, doc)) throw new DomainError("Recipient is missing, suppressed or not qualified.", 409);
  // Intentionally impossible to enable through an environment flag or a customer UI.
  // A later approved integration needs consent checks, queue rechecks, signed opt-out
  // tokens, idempotency, bounce/complaint webhooks, rate limits and sender verification.
  throw new DomainError("Live sending is not implemented or authorised. Drafts only.", 403);
}
