import { combine } from '@atlaskit/pragmatic-drag-and-drop/utils/combine';
import {
  draggable,
  dropTargetForElements,
} from '@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter';
import { attachClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/attach-closest-edge';
import { extractClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/extract-closest-edge';
import type { Edge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/types';
import type { CardView } from '@knitpad/shared';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { isCardDragData, type CardDragData, type CardTargetData } from './drag-data.ts';

function displayTitle(title: string): string {
  return title.trim() === '' ? 'Untitled card' : title;
}

/**
 * One card. Pointer: the whole card drags (not while its title is being edited), and it is a drop
 * target that knows which half the pointer is over. Keyboard: the grip button picks it up; the
 * board handles the rest of the keyboard move (`onMoveKey`).
 */
export function BoardCard({
  card,
  columnId,
  lifted,
  readOnly,
  instructionsId,
  onMoveKey,
  onHandleBlur,
  onRename,
  onDelete,
}: {
  card: CardView;
  columnId: string;
  /** True while this card is being moved with the keyboard. */
  lifted: boolean;
  /** Viewers (D50): no moving, editing or deleting. */
  readOnly: boolean;
  instructionsId: string;
  onMoveKey: (event: KeyboardEvent<HTMLButtonElement>, card: CardView) => void;
  /** Focus left the grip; `next` is where it went (null when the grip was removed). */
  onHandleBlur: (card: CardView, next: EventTarget | null) => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const element = useRef<HTMLLIElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.title);
  const [dragging, setDragging] = useState(false);
  const [edge, setEdge] = useState<Edge | null>(null);
  const title = displayTitle(card.title);

  useEffect(() => {
    const node = element.current;
    if (node === null) return undefined;
    return combine(
      draggable({
        element: node,
        canDrag: () => !editing && !readOnly,
        getInitialData: (): CardDragData => ({ type: 'card', cardId: card.id }),
        onDragStart: () => setDragging(true),
        onDrop: () => setDragging(false),
      }),
      dropTargetForElements({
        element: node,
        canDrop: ({ source }) => !readOnly && isCardDragData(source.data),
        getData: ({ input, element: target }) =>
          attachClosestEdge(
            { type: 'card-target', cardId: card.id, columnId } satisfies CardTargetData,
            { input, element: target, allowedEdges: ['top', 'bottom'] },
          ),
        onDrag: ({ self, source }) =>
          setEdge(source.data['cardId'] === card.id ? null : extractClosestEdge(self.data)),
        onDragLeave: () => setEdge(null),
        onDrop: () => setEdge(null),
      }),
    );
  }, [card.id, columnId, editing, readOnly]);

  // The person just chose to edit the title: put the cursor there.
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  function commit(): void {
    setEditing(false);
    if (draft !== card.title) onRename(draft);
  }

  return (
    <li
      ref={element}
      data-card-id={card.id}
      className={`group kp-enter relative rounded-xl border bg-surface p-2.5 shadow-soft transition-[box-shadow,opacity,transform] duration-200 ease-out ${
        lifted
          ? 'border-accent-strong shadow-lift ring-2 ring-accent/60 motion-safe:-rotate-1'
          : 'border-line hover:shadow-lift'
      } ${dragging ? 'opacity-40' : ''}`}
    >
      {edge !== null && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-accent-strong ${
            edge === 'top' ? '-top-[5px]' : '-bottom-[5px]'
          }`}
        />
      )}
      <div className="flex items-start gap-1.5">
        {!readOnly && (
          <button
            type="button"
            data-card-handle={card.id}
            aria-label={`Move ${title}`}
            // While the card is lifted the live region gives the keys; repeating the instructions
            // after every arrow key made NVDA read them again each time (the NVDA pass, D67).
            aria-describedby={lifted ? undefined : instructionsId}
            aria-pressed={lifted}
            onKeyDown={(event) => onMoveKey(event, card)}
            onBlur={(event) => onHandleBlur(card, event.relatedTarget)}
            className="kp-press -ml-1 mt-0.5 grid size-7 shrink-0 cursor-grab place-items-center rounded-lg text-muted hover:bg-raised hover:text-ink aria-pressed:bg-accent-soft aria-pressed:text-ink"
          >
            <svg viewBox="0 0 12 16" aria-hidden="true" className="h-4 w-3 fill-current">
              {[3, 8, 13].flatMap((y) => [
                <circle key={`l${String(y)}`} cx="3" cy={y} r="1.3" />,
                <circle key={`r${String(y)}`} cx="9" cy={y} r="1.3" />,
              ])}
            </svg>
          </button>
        )}
        {editing ? (
          <input
            ref={input}
            aria-label="Card title"
            value={draft}
            maxLength={500}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit();
              if (event.key === 'Escape') {
                setDraft(card.title);
                setEditing(false);
              }
            }}
            className="min-w-0 flex-1 rounded-lg border border-line bg-raised px-2 py-1 text-[15px]"
          />
        ) : (
          <p
            className={`min-w-0 flex-1 break-words py-1 text-[15px] leading-snug ${
              card.title.trim() === '' ? 'text-muted' : ''
            }`}
          >
            {title}
          </p>
        )}
        {!editing && !readOnly && (
          <div className="flex shrink-0 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
            <button
              type="button"
              aria-label={`Edit ${title}`}
              onClick={() => {
                setDraft(card.title);
                setEditing(true);
              }}
              className="kp-press grid size-7 place-items-center rounded-lg text-muted hover:bg-raised hover:text-ink"
            >
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
                className="size-3.5 fill-none stroke-current"
                strokeWidth="1.6"
              >
                <path d="M10.5 2.5l3 3L6 13H3v-3z" strokeLinejoin="round" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={`Delete ${title}`}
              onClick={onDelete}
              className="kp-press grid size-7 place-items-center rounded-lg text-muted hover:bg-raised hover:text-danger"
            >
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
                className="size-3.5 fill-none stroke-current"
                strokeWidth="1.6"
              >
                <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        )}
      </div>
      {card.recovered && (
        <p className="mt-1 pl-7 text-xs text-muted">
          Recovered: its column was deleted while it moved. Move it where it belongs.
        </p>
      )}
    </li>
  );
}
