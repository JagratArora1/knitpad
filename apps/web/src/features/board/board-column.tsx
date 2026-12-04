import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter';
import type { CardView, ColumnView } from '@knitpad/shared';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { BoardCard } from './board-card.tsx';
import { isCardDragData, type ColumnTargetData } from './drag-data.ts';

function displayTitle(title: string): string {
  return title.trim() === '' ? 'Untitled column' : title;
}

/** One column: its title (renamable), its cards in order, and a field to add a card. */
export function BoardColumn({
  column,
  movingId,
  readOnly,
  instructionsId,
  onMoveKey,
  onHandleBlur,
  onRename,
  onDelete,
  onAddCard,
  onRenameCard,
  onDeleteCard,
}: {
  column: ColumnView;
  /** The card being moved with the keyboard, if any. */
  movingId: string | null;
  /** Viewers (D50): the column and its cards can't be changed. */
  readOnly: boolean;
  instructionsId: string;
  onMoveKey: (event: KeyboardEvent<HTMLButtonElement>, card: CardView) => void;
  onHandleBlur: (card: CardView, next: EventTarget | null) => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  onAddCard: (title: string) => void;
  onRenameCard: (card: CardView, title: string) => void;
  onDeleteCard: (card: CardView) => void;
}) {
  const headingId = useId();
  const list = useRef<HTMLOListElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(column.title);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [newCard, setNewCard] = useState('');
  const title = displayTitle(column.title);

  useEffect(() => {
    const node = list.current;
    if (node === null) return undefined;
    return dropTargetForElements({
      element: node,
      canDrop: ({ source }) => !readOnly && isCardDragData(source.data),
      getData: (): ColumnTargetData => ({ type: 'column-target', columnId: column.id }),
      // Highlighted only when the pointer is over the column itself, not over one of its cards.
      onDrag: ({ location }) => setOver(location.current.dropTargets[0]?.element === node),
      onDragLeave: () => setOver(false),
      onDrop: () => setOver(false),
    });
  }, [column.id, readOnly]);

  useEffect(() => {
    if (renaming) titleInput.current?.select();
  }, [renaming]);

  function commitRename(): void {
    setRenaming(false);
    if (draft !== column.title) onRename(draft);
  }

  function addCard(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (newCard.trim() === '') return;
    onAddCard(newCard);
    setNewCard('');
  }

  return (
    <section
      aria-labelledby={headingId}
      className="kp-enter flex w-[17.5rem] shrink-0 snap-start flex-col rounded-2xl border border-line bg-surface/70 p-3 shadow-soft backdrop-blur"
    >
      <header className="mb-3 flex items-center gap-2 px-1">
        {renaming ? (
          <input
            ref={titleInput}
            aria-label="Column name"
            value={draft}
            maxLength={500}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitRename}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitRename();
              if (event.key === 'Escape') {
                setDraft(column.title);
                setRenaming(false);
              }
            }}
            className="min-w-0 flex-1 rounded-lg border border-line bg-raised px-2 py-1 text-sm font-semibold"
          />
        ) : (
          <>
            <h2 id={headingId} className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">
              {title}
            </h2>
            {!readOnly && (
              <button
                type="button"
                aria-label={`Rename column ${title}`}
                onClick={() => {
                  setDraft(column.title);
                  setRenaming(true);
                }}
                className="kp-press grid size-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-raised hover:text-ink"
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
            )}
          </>
        )}
        <span className="rounded-full bg-raised px-2 py-0.5 text-xs tabular-nums text-muted">
          <span className="sr-only">Cards: </span>
          {column.cards.length}
        </span>
      </header>

      <ol
        ref={list}
        aria-label={`${title} cards`}
        className={`flex min-h-16 flex-1 flex-col gap-2 rounded-xl p-0.5 transition-colors duration-150 ${
          over ? 'bg-accent-soft' : ''
        }`}
      >
        {column.cards.map((card) => (
          <BoardCard
            key={card.id}
            card={card}
            columnId={column.id}
            lifted={card.id === movingId}
            readOnly={readOnly}
            instructionsId={instructionsId}
            onMoveKey={onMoveKey}
            onHandleBlur={onHandleBlur}
            onRename={(next) => onRenameCard(card, next)}
            onDelete={() => onDeleteCard(card)}
          />
        ))}
      </ol>

      {!readOnly && (
        <>
          <form className="mt-3 flex gap-2" onSubmit={addCard}>
            <input
              aria-label={`New card in ${title}`}
              placeholder="Add a card"
              value={newCard}
              maxLength={500}
              onChange={(event) => setNewCard(event.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-line bg-raised px-3 py-2 text-sm placeholder:text-muted/70"
            />
            <button
              type="submit"
              className="kp-press rounded-xl bg-ink px-3 py-2 text-sm font-medium text-canvas shadow-soft"
            >
              Add
            </button>
          </form>

          <div className="mt-2 flex justify-end gap-2 text-xs">
            {confirmingDelete ? (
              <>
                <button
                  type="button"
                  onClick={onDelete}
                  className="kp-press rounded-lg bg-danger px-2.5 py-1 font-medium text-white"
                >
                  Delete {title} and its cards
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="rounded-lg px-2.5 py-1 text-muted hover:text-ink"
                >
                  Keep it
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="rounded-lg px-2.5 py-1 text-muted hover:bg-raised hover:text-danger"
              >
                Delete column
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
