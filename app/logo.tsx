export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <svg
        width="26"
        height="26"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle cx="16" cy="16" r="13.5" className="fill-stage" />
        <circle cx="16" cy="16" r="13.5" className="stroke-cobalt" strokeWidth="1.6" />
        <circle cx="11.5" cy="12.5" r="3.4" fill="#d3008f" />
        <circle cx="20.5" cy="12.5" r="3.4" fill="#d3008f" />
        <circle cx="9.5" cy="19.5" r="3.4" fill="#d3008f" />
        <circle cx="16" cy="21" r="3.4" fill="#d3008f" />
        <circle cx="22.5" cy="19" r="3.4" fill="#d3008f" />
        <circle cx="11.5" cy="12.5" r="1.3" fill="#4cc38a" />
        <circle cx="20.5" cy="12.5" r="1.3" fill="#e8a33d" />
        <circle cx="9.5" cy="19.5" r="1.3" fill="#5ea6f4" />
        <circle cx="16" cy="21" r="1.3" fill="#e6e6e6" />
        <circle cx="22.5" cy="19" r="1.3" fill="#8b7dd8" />
      </svg>
      <span className="font-display text-[15px] font-semibold tracking-tight">
        Kabelki
      </span>
      <span aria-hidden="true" className="hidden h-4 w-px bg-hairline sm:block" />
      <span className="hidden text-[13px] font-medium text-ink-soft sm:block">
        Instatel
      </span>
    </span>
  );
}
