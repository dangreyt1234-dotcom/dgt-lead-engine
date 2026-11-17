import { useQueryClient } from "@tanstack/react-query";
import { getGetWorkspaceQueryKey, useGetWorkspace } from "@workspace/api-client-react";

export function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "data" in err) {
    const data = (err as { data: unknown }).data;
    if (data && typeof data === "object" && "error" in data) {
      const e = (data as { error: unknown }).error;
      if (typeof e === "string" && e) return e;
    }
  }
  if (err instanceof Error && err.message) return err.message;
  return "Something went wrong. Please try again.";
}

export function useRefresh() {
  const qc = useQueryClient();
  return {
    workspace: () => qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() }),
    previews: () => qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("/preview") }),
  };
}

export function useWorkspace() {
  const q = useGetWorkspace({ query: { refetchInterval: 60000, refetchOnWindowFocus: true } });
  const role = q.data?.role ?? "viewer";
  return { ...q, ws: q.data, role, canEdit: role === "owner" || role === "editor", isOwner: role === "owner" };
}

export const LEGAL_LABEL: Record<string, string> = {
  not_assessed: "Not assessed",
  legitimate_interest_review: "Legitimate interest — reviewed",
  consent_recorded: "Consent recorded",
};

export const CSV_HEADERS = "company,email,website,location,industry,sourceUrl,serviceFit,evidence,legalBasis";

export function fmtDate(s?: string) {
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
