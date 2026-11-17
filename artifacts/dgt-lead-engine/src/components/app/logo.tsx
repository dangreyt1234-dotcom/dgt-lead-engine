export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#123C3A" />
      <circle cx="32" cy="32" r="17" fill="none" stroke="#F4EBDD" strokeWidth="3" />
      <circle cx="32" cy="32" r="9" fill="none" stroke="#F4EBDD" strokeWidth="3" opacity=".55" />
      <path d="M32 8v10M32 46v10M8 32h10M46 32h10" stroke="#F4EBDD" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="32" r="4.5" fill="#F2A33A" />
    </svg>
  );
}
export function Wordmark({ light }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <LogoMark />
      <span className="leading-none">
        <span className={`font-display block text-[15px] font-extrabold ${light ? "text-sidebar-foreground" : ""}`}>DGT Lead Engine</span>
        <span className={`font-mono text-[9px] uppercase tracking-[0.2em] ${light ? "text-sidebar-foreground/60" : "text-muted-foreground"}`}>by DGT Destination</span>
      </span>
    </span>
  );
}
