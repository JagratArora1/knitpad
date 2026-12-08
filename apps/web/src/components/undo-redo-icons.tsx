/** An 18 px line icon on a 24 px grid. Decorative: the button's label names it. */
function LineIcon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

export function UndoIcon() {
  return <LineIcon d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />;
}

export function RedoIcon() {
  return <LineIcon d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />;
}

/** A clock turning back: version history. */
export function HistoryIcon() {
  return <LineIcon d="M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2" />;
}
