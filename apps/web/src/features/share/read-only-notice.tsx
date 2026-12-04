/** Tells a viewer why nothing here can be changed (M4, D50); the sync server enforces it too. */
export function ReadOnlyNotice({ what }: { what: 'note' | 'board' | 'workspace' }) {
  return (
    <p className="kp-enter flex items-center gap-2 rounded-xl border border-line bg-accent-soft/70 px-3 py-2 text-sm">
      <svg
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="size-4 shrink-0 fill-none stroke-current"
        strokeWidth="1.5"
      >
        <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
        <circle cx="8" cy="8" r="2" />
      </svg>
      View only: you can read this {what} but not change it.
    </p>
  );
}
