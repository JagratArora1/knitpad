import type { BoardView } from '@knitpad/shared';
import { useMemo } from 'react';
import { boardVersionView } from './board-version.ts';
import { UnreadableVersion } from './unreadable-version.tsx';

// Apart from the note preview, so a board doesn't load the editor (M7, D59).

/** A saved board version, read-only. */
export function BoardVersionPreview({ state }: { state: Uint8Array }) {
  const view = useMemo(() => boardVersionView(state), [state]);
  return view === null ? <UnreadableVersion /> : <BoardPreview view={view} />;
}

/** A board version: its columns and their cards, in order, read-only. */
function BoardPreview({ view }: { view: BoardView }) {
  if (view.columns.length === 0) {
    return <p className="text-sm text-muted">This version of the board has no columns.</p>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
      {view.columns.map((column) => {
        const title = column.title === '' ? 'Untitled column' : column.title;
        return (
          <section
            key={column.id}
            aria-label={title}
            className="space-y-2 rounded-xl bg-raised p-3"
          >
            <h3 className="text-sm font-semibold text-ink">{title}</h3>
            {column.cards.length === 0 ? (
              <p className="text-xs text-muted">No cards</p>
            ) : (
              <ul className="space-y-1.5">
                {column.cards.map((card) => (
                  <li
                    key={card.id}
                    className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink"
                  >
                    {card.title === '' ? 'Untitled card' : card.title}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
