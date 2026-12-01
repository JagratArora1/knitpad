/** The knitpad mark: three yarn strokes on a rounded tile. Decorative; the wordmark carries the name. */
export function LogoMark({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill="#1c1917" />
      <path
        d="M18 20c8 0 8 8 14 8s6-8 14-8M18 32c8 0 8 8 14 8s6-8 14-8M18 44c8 0 8 8 14 8s6-8 14-8"
        fill="none"
        stroke="#f5b62a"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
