import { monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter';
import { extractClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/extract-closest-edge';
import {
  addCard,
  addColumn,
  createId,
  deleteCard,
  deleteColumn,
  editCard,
  moveCard,
  renameColumn,
  type CardView,
} from '@knitpad/shared';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import type { VersionSource } from '../../lib/versions/version-source.ts';
import { restoreBoardVersion } from '../history/board-version.ts';
import { VersionHistory } from '../history/version-history.tsx';
import { BoardVersionPreview } from '../history/board-version-preview.tsx';
import { BoardColumn } from './board-column.tsx';
import {
  ANNOUNCE,
  dropSlot,
  isArrowKey,
  isSameSlot,
  locate,
  preview,
  step,
  type KeyboardMove,
} from './board-model.ts';
import { isCardDragData, isCardTargetData, isColumnTargetData } from './drag-data.ts';
import { UndoButtons } from './undo-buttons.tsx';
import { historyCommand, type HistoryCommand } from './undo-shortcut.ts';
import { useBoardUndo } from './use-board-undo.ts';
import { useBoardView } from './use-board-view.ts';

const STARTER_COLUMNS = ['To do', 'Doing', 'Done'] as const;

function cardTitle(view: ReturnType<typeof useBoardView>, cardId: string): string {
  return locate(view, cardId)?.card.title ?? '';
}

function historyMessage(command: HistoryCommand, done: boolean): string {
  if (!done) return `Nothing to ${command}.`;
  return command === 'undo' ? 'Undone.' : 'Redone.';
}

/**
 * A kanban board (M4): columns of cards from the board's Y.Doc, live. Cards move by pointer (drag
 * and drop) or by keyboard: on a card's grip, Space or Enter picks it up, the arrow keys move it
 * (shown in place, nothing written yet), Space or Enter drops it, Escape cancels. Each step is
 * announced in a live region. Both paths end in one `moveCard` write (D9).
 *
 * Undo and redo (M5, D53) take back this person's own steps only: buttons above the columns, and
 * Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y (Cmd on a Mac) anywhere on the page outside a text field.
 * History (M5, D55) lists the board's versions; restoring one is a single undo step.
 */
export function Board({
  board,
  readOnly = false,
  versions = null,
}: {
  board: Y.Doc;
  readOnly?: boolean;
  /** The board's versions (null while they can't be reached). */
  versions?: VersionSource | null;
}) {
  const view = useBoardView(board);
  const history = useBoardUndo(board);
  const { undo, redo } = history;
  const [move, setMove] = useState<KeyboardMove | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [focusTarget, setFocusTarget] = useState<{ cardId: string } | null>(null);
  const [newColumn, setNewColumn] = useState('');
  const instructionsId = useId();
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(view);

  // A move whose card vanished (deleted on another device) simply ends.
  const activeMove = move !== null && locate(view, move.cardId) !== null ? move : null;
  const shown = preview(view, activeMove);

  useEffect(() => {
    latest.current = view;
  }, [view]);

  // Keep focus on the card's grip through a keyboard move: moving to another column re-renders it
  // in that column's list.
  useEffect(() => {
    if (focusTarget === null) return;
    // Card ids are checked by `readBoard` (letters, digits, `_` and `-`), so need no escaping.
    const grip = root.current?.querySelector<HTMLElement>(
      `[data-card-handle="${focusTarget.cardId}"]`,
    );
    grip?.focus();
  }, [focusTarget, shown]);

  // Pointer drops: the innermost drop target says where (a card's top or bottom half, or a
  // column's empty space).
  useEffect(
    () =>
      monitorForElements({
        canMonitor: ({ source }) => !readOnly && isCardDragData(source.data),
        onDrop: ({ source, location }) => {
          if (!isCardDragData(source.data)) return;
          const target = location.current.dropTargets[0];
          if (target === undefined) return;
          const current = latest.current;
          const cardId = source.data.cardId;
          const slot = isCardTargetData(target.data)
            ? dropSlot(current, cardId, {
                columnId: target.data.columnId,
                cardId: target.data.cardId,
                edge: extractClosestEdge(target.data),
              })
            : isColumnTargetData(target.data)
              ? dropSlot(current, cardId, { columnId: target.data.columnId })
              : null;
          if (slot === null || isSameSlot(current, cardId, slot)) return;
          moveCard(board, cardId, slot, LOCAL_ORIGIN);
          setAnnouncement(ANNOUNCE.dropped(current, cardId, slot, cardTitle(current, cardId)));
        },
      }),
    [board, readOnly],
  );

  // Ctrl+Z and friends anywhere on the page, except where a text field or dialog has its own undo.
  useEffect(() => {
    if (readOnly) return;
    function onKeyDown(event: globalThis.KeyboardEvent): void {
      const command = historyCommand(event);
      if (command === null) return;
      event.preventDefault();
      setAnnouncement(historyMessage(command, command === 'undo' ? undo() : redo()));
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [readOnly, undo, redo]);

  function onMoveKey(event: KeyboardEvent<HTMLButtonElement>, card: CardView): void {
    const pickOrDrop = event.key === ' ' || event.key === 'Enter';
    if (activeMove === null || activeMove.cardId !== card.id) {
      if (!pickOrDrop) return;
      event.preventDefault();
      const found = locate(view, card.id);
      if (found === null) return;
      const next: KeyboardMove = { cardId: card.id, from: found.slot, to: found.slot };
      setMove(next);
      setFocusTarget({ cardId: card.id });
      setAnnouncement(ANNOUNCE.pickedUp(view, next, card.title));
      return;
    }
    if (isArrowKey(event.key)) {
      event.preventDefault();
      const next = { ...activeMove, to: step(view, activeMove, event.key) };
      setMove(next);
      setFocusTarget({ cardId: card.id });
      setAnnouncement(ANNOUNCE.moved(view, next, card.title));
    } else if (pickOrDrop) {
      event.preventDefault();
      if (!isSameSlot(view, card.id, activeMove.to)) {
        moveCard(board, card.id, activeMove.to, LOCAL_ORIGIN);
      }
      setMove(null);
      setFocusTarget({ cardId: card.id });
      setAnnouncement(ANNOUNCE.dropped(view, card.id, activeMove.to, card.title));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancel(activeMove, card.title);
    }
  }

  function cancel(current: KeyboardMove, title: string): void {
    setMove(null);
    setFocusTarget({ cardId: current.cardId });
    setAnnouncement(ANNOUNCE.cancelled(view, current, title));
  }

  // Tabbing or clicking away from the grip mid-move cancels it. A grip removed from the page (the
  // card re-rendered in another column) blurs with nowhere to go; that isn't leaving.
  function onHandleBlur(card: CardView, next: EventTarget | null): void {
    if (activeMove === null || activeMove.cardId !== card.id || next === null) return;
    setMove(null);
    setFocusTarget(null);
    setAnnouncement(ANNOUNCE.cancelled(view, activeMove, card.title));
  }

  function createColumn(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (newColumn.trim() === '') return;
    addColumn(board, { id: createId(), title: newColumn }, LOCAL_ORIGIN);
    setNewColumn('');
  }

  return (
    <div ref={root} className="space-y-4">
      <p id={instructionsId} className="sr-only">
        Press Space or Enter to pick up the card. Then use the arrow keys to move it between
        positions and columns, Space or Enter to drop it, and Escape to cancel.
      </p>
      <p aria-live="assertive" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VersionHistory
          source={versions}
          what="board"
          readOnly={readOnly}
          preview={(state) => <BoardVersionPreview state={state} />}
          restore={(state) => restoreBoardVersion(board, state)}
        />
        {!readOnly && (
          <UndoButtons
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onCommand={(command) =>
              setAnnouncement(historyMessage(command, command === 'undo' ? undo() : redo()))
            }
          />
        )}
      </div>

      {view.columns.length === 0 && (
        <section
          aria-label="Empty board"
          className="kp-enter flex flex-col items-start gap-3 rounded-2xl border border-dashed border-line bg-surface/50 p-6"
        >
          <p className="leading-relaxed text-muted">
            {readOnly
              ? 'This board has no columns yet.'
              : 'This board has no columns yet. Start with the usual three, or add your own below.'}
          </p>
          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                // One transaction, so one undo step takes back all three.
                board.transact(() => {
                  for (const title of STARTER_COLUMNS) {
                    addColumn(board, { id: createId(), title }, LOCAL_ORIGIN);
                  }
                }, LOCAL_ORIGIN);
              }}
              className="kp-press rounded-xl bg-ink px-4 py-2 font-medium text-canvas shadow-lift"
            >
              Add To do, Doing and Done
            </button>
          )}
          {view.strays.length > 0 && (
            <p role="status" className="text-sm text-muted">
              {view.strays.length === 1 ? '1 card is' : `${String(view.strays.length)} cards are`}{' '}
              waiting for a column: add one and they will appear in it.
            </p>
          )}
        </section>
      )}

      <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        {shown.columns.map((column) => (
          <BoardColumn
            key={column.id}
            column={column}
            movingId={activeMove?.cardId ?? null}
            readOnly={readOnly}
            instructionsId={instructionsId}
            onMoveKey={onMoveKey}
            onHandleBlur={onHandleBlur}
            onRename={(title) => renameColumn(board, column.id, title, LOCAL_ORIGIN)}
            onDelete={() => {
              deleteColumn(board, column.id, LOCAL_ORIGIN);
              setAnnouncement(`Deleted column ${column.title.trim() || 'Untitled column'}.`);
            }}
            onAddCard={(title) =>
              addCard(board, { id: createId(), columnId: column.id, title }, LOCAL_ORIGIN)
            }
            onRenameCard={(card, title) => editCard(board, card.id, { title }, LOCAL_ORIGIN)}
            onDeleteCard={(card) => {
              deleteCard(board, card.id, LOCAL_ORIGIN);
              setAnnouncement(`Deleted ${card.title.trim() || 'untitled card'}.`);
            }}
          />
        ))}
        {!readOnly && (
          <form
            onSubmit={createColumn}
            className="flex w-[17.5rem] shrink-0 snap-start flex-col gap-2 self-start rounded-2xl border border-dashed border-line bg-surface/40 p-3"
          >
            <label htmlFor={`${instructionsId}-new-column`} className="px-1 text-sm font-medium">
              New column
            </label>
            <div className="flex gap-2">
              <input
                id={`${instructionsId}-new-column`}
                placeholder="Name"
                value={newColumn}
                maxLength={500}
                onChange={(event) => setNewColumn(event.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-line bg-raised px-3 py-2 text-sm placeholder:text-muted/70"
              />
              <button
                type="submit"
                className="kp-press rounded-xl bg-ink px-3 py-2 text-sm font-medium text-canvas shadow-soft"
              >
                Add column
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
