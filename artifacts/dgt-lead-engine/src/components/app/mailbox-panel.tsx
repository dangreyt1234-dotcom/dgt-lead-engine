import { useState, type FormEvent } from "react";
import { CheckCircle2, Mail } from "lucide-react";
import { getGetMailboxQueryKey, useDeleteMailbox, useGetMailbox, useSaveMailbox, useSendMailboxTest, useVerifyMailbox } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Field, InlineError, Panel } from "@/components/app/bits";
import { useRefresh } from "@/lib/api";

const PRESETS = [
  { label: "Gmail", host: "smtp.gmail.com", port: 465 },
  { label: "Outlook / Hotmail", host: "smtp-mail.outlook.com", port: 587 },
];

export function MailboxPanel() {
  const qc = useQueryClient();
  const q = useGetMailbox();
  const save = useSaveMailbox(); const test = useSendMailboxTest(); const verify = useVerifyMailbox(); const del = useDeleteMailbox();
  const refresh = useRefresh(); const { toast } = useToast();
  const [f, setF] = useState({ fromEmail: "", smtpHost: "smtp.gmail.com", smtpPort: 465, username: "", password: "" });
  const [code, setCode] = useState("");
  const [editing, setEditing] = useState(false);
  const m = q.data;
  const reload = () => { qc.invalidateQueries({ queryKey: getGetMailboxQueryKey() }); refresh.workspace(); refresh.previews(); };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === "smtpPort" ? Number(e.target.value) : e.target.value });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ data: { fromEmail: f.fromEmail, smtpHost: f.smtpHost, smtpPort: f.smtpPort, username: f.username || f.fromEmail, ...(f.password ? { password: f.password } : {}) } }, {
      onSuccess: () => { setF({ ...f, password: "" }); setEditing(false); reload(); toast({ title: "Mailbox saved", description: "Now send the test email to prove it's yours." }); },
    });
  };

  return (
    <Panel title="Email sending: your mailbox" aside={m?.verified ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary"><CheckCircle2 className="h-4 w-4" />Verified</span> : undefined}>
      <p className="mb-3 text-xs text-muted-foreground">Connect your own mailbox so approved emails can later go out from your address. Nothing is sent to leads yet. The only email sent from here is a test code to yourself. Your password is stored encrypted and never shown again.</p>
      {m?.configured && !editing ? (
        <div className="space-y-4">
          <p className="rounded-lg bg-muted p-3 text-sm" data-testid="text-mailbox-summary"><Mail className="mr-1.5 inline h-4 w-4" />{m.fromEmail} via {m.smtpHost}:{m.smtpPort}</p>
          {!m.verified && (
            <div className="space-y-3 rounded-lg border border-dashed border-input p-3">
              <p className="text-sm font-semibold">Step 1: send yourself a code</p>
              <Button type="button" variant="outline" disabled={test.isPending} onClick={() => test.mutate(undefined, { onSuccess: (r) => { reload(); toast({ title: "Test email sent", description: r.message }); } })} data-testid="button-send-test">{test.isPending ? "Sending…" : "Send test email"}</Button>
              <InlineError error={test.error} />
              <p className="text-sm font-semibold">Step 2: type the 6-digit code from that email</p>
              <div className="flex gap-2">
                <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="123456" className="font-mono" aria-label="Verification code" data-testid="input-mailbox-code" />
                <Button type="button" disabled={code.length !== 6 || verify.isPending} onClick={() => verify.mutate({ data: { code } }, { onSuccess: () => { setCode(""); reload(); toast({ title: "Mailbox verified" }); } })} data-testid="button-verify-code">{verify.isPending ? "Checking…" : "Verify"}</Button>
              </div>
              <InlineError error={verify.error} />
            </div>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => { setF({ ...f, fromEmail: m.fromEmail ?? "", smtpHost: m.smtpHost ?? "", smtpPort: m.smtpPort ?? 465, username: m.username ?? "", password: "" }); setEditing(true); }}>Change details</Button>
            <Button type="button" variant="ghost" className="text-destructive" disabled={del.isPending} onClick={() => del.mutate(undefined, { onSuccess: () => { reload(); toast({ title: "Mailbox removed" }); } })}>Remove mailbox</Button>
          </div>
          <InlineError error={del.error} />
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => <Button key={p.label} type="button" size="sm" variant="outline" onClick={() => setF({ ...f, smtpHost: p.host, smtpPort: p.port })}>{p.label}</Button>)}
          </div>
          <Field label="Your email address" htmlFor="mb-from"><Input id="mb-from" type="email" required value={f.fromEmail} onChange={set("fromEmail")} data-testid="input-mailbox-from" /></Field>
          <Field label="Mail server (SMTP)" htmlFor="mb-host"><Input id="mb-host" required value={f.smtpHost} onChange={set("smtpHost")} data-testid="input-mailbox-host" /></Field>
          <Field label="Port" htmlFor="mb-port" hint="465 (secure) or 587."><Input id="mb-port" required inputMode="numeric" value={String(f.smtpPort)} onChange={set("smtpPort")} data-testid="input-mailbox-port" /></Field>
          <Field label="Username" htmlFor="mb-user" hint="Usually your email address. Leave empty to use it."><Input id="mb-user" value={f.username} onChange={set("username")} data-testid="input-mailbox-user" /></Field>
          <Field label={m?.configured ? "App password (leave empty to keep the saved one)" : "App password"} htmlFor="mb-pass" hint="For Gmail this is a 16-letter app password from your Google account security page, not your normal password."><Input id="mb-pass" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} data-testid="input-mailbox-password" /></Field>
          <InlineError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending} data-testid="button-save-mailbox">{save.isPending ? "Saving…" : "Save mailbox"}</Button>
            {editing && <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </form>
      )}
    </Panel>
  );
}
