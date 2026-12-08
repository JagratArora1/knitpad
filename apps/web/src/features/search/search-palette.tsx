import { parseDocName, type DocEntry } from '@knitpad/shared';
import { useNavigate } from '@tanstack/react-router';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import { useSearchSession } from './search-context.ts';
import type { SearchHit } from './search-index.ts';
import type { SearchSession, SearchSnapshot } from './search-session.ts';

/** Results shown at most. */
export const RESULT_LIMIT = 8;
/** Typing pause before a search runs. */
export const QUERY_DELAY_MS = 200;

const OFF: SearchSnapshot = { status: 'off', problem: null };
const noSubscription = () => () => undefined;

function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
}

function useSearchSnapshot(session: SearchSession | null): SearchSnapshot {
  return useSyncExternalStore(
    session?.subscribe ?? noSubscription,
    session?.snapshot ?? (() => OFF),
  );
}

interface Result extends SearchHit {
  readonly docId: string;
  readonly title: string;
}

/**
 * Search the workspace's notes by meaning (M6 box 4, D58): a Search button and Ctrl/Cmd+K open a
 * modal dialog with a combobox (WAI-ARIA APG, list autocomplete): typing searches, the arrow keys
 * move through the results while focus stays in the field, and Enter or a click opens the note at
 * the matching block.
 */
export function SearchPalette({
  workspaceId,
  entries,
}: {
  workspaceId: string;
  /** The workspace's notes and boards: titles for the results, and which notes still exist. */
  entries: readonly DocEntry[];
}) {
  const session = useSearchSession();
  const snapshot = useSearchSnapshot(session);
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const ids = useId();
  const listId = `${ids}-results`;
  const titleId = `${ids}-title`;
  const optionId = (index: number) => `${ids}-result-${String(index)}`;

  const titles = new Map(
    entries.filter((entry) => entry.kind === 'note').map((entry) => [entry.id, entry.title]),
  );
  const results: Result[] = (hits ?? []).flatMap((hit) => {
    const name = parseDocName(hit.docName);
    const title = name === null ? undefined : titles.get(name.docId);
    if (name === null || title === undefined) return [];
    return [{ ...hit, docId: name.docId, title: title === '' ? 'Untitled' : title }];
  });

  // Ctrl+K (Cmd+K on a Mac) anywhere in the workspace.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key.toLowerCase() !== 'k' || event.altKey || event.shiftKey) return;
      if (!(isMac() ? event.metaKey : event.ctrlKey)) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const node = dialog.current;
    if (node === null) return;
    if (open && !node.open) {
      node.showModal();
      input.current?.focus();
      session?.start();
    }
    if (!open && node.open) node.close();
  }, [open, session]);

  // Search once typing pauses, and again when indexing moves on (results typed for while the
  // model loads or notes are indexed would otherwise stay stale); an older query's reply is dropped.
  const { status: phase } = snapshot;
  useEffect(() => {
    if (!open || session === null) return;
    const text = query.trim();
    let current = true;
    const timer = window.setTimeout(() => {
      if (text === '') {
        setHits(null);
        setSearching(false);
        return;
      }
      setSearching(true);
      session.search(text, RESULT_LIMIT).then(
        (found) => {
          if (!current) return;
          setHits(found);
          setActive(-1);
          setFailure(null);
          setSearching(false);
        },
        (error: unknown) => {
          if (!current) return;
          setFailure(error instanceof Error ? error.message : String(error));
          setSearching(false);
        },
      );
    }, QUERY_DELAY_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, query, session, phase]);

  function close(): void {
    setOpen(false);
    setQuery('');
    setHits(null);
    setActive(-1);
    setFailure(null);
  }

  function choose(result: Result): void {
    close();
    void navigate({
      to: '/w/$workspaceId/n/$docId',
      params: { workspaceId, docId: result.docId },
      search: result.kind === 'block' ? { block: result.index } : {},
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (results.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => (index + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => (index <= 0 ? results.length - 1 : index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const result = results[Math.max(active, 0)];
      if (result !== undefined) choose(result);
    }
  }

  const status = statusText({
    snapshot,
    query: query.trim(),
    searching,
    failure,
    count: hits === null ? null : results.length,
  });
  const expanded = results.length > 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        className="kp-press flex w-full items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2 text-sm text-muted shadow-soft hover:text-ink"
      >
        <SearchIcon />
        <span className="flex-1 text-left">Search notes</span>
        <kbd className="rounded-md border border-line bg-surface px-1.5 py-0.5 font-sans text-xs">
          {isMac() ? '⌘K' : 'Ctrl K'}
        </kbd>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={close}
        className="kp-dialog mx-auto mt-[12vh] w-[min(40rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-lift backdrop:bg-ink/40 backdrop:backdrop-blur-sm"
      >
        <h2 id={titleId} className="sr-only">
          Search notes
        </h2>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <SearchIcon />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label="Search notes by meaning"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Search by meaning, e.g. “when is the launch review?”"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 bg-transparent py-4 text-base outline-none placeholder:text-muted/80"
          />
          <button
            type="button"
            onClick={close}
            className="kp-press rounded-lg border border-line bg-raised px-2 py-1 text-xs text-muted hover:text-ink"
          >
            Esc
            <span className="sr-only"> (close search)</span>
          </button>
        </div>
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching notes"
          className="max-h-[50vh] overflow-y-auto p-2 empty:hidden"
        >
          {results.map((result, index) => (
            // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events -- the combobox pattern: the field handles the keys (arrows, Enter) and options never take focus.
            <li
              key={`${result.docName}:${String(result.index)}`}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              // Keep focus in the field, as the combobox pattern needs.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(result)}
              onMouseMove={() => setActive(index)}
              className="kp-enter cursor-pointer rounded-xl px-3 py-2.5 aria-selected:bg-accent-soft"
            >
              <span className="block truncate text-sm font-medium">{result.title}</span>
              <span className="line-clamp-2 block text-sm text-muted">
                {result.kind === 'block' ? result.text : 'Note title'}
              </span>
            </li>
          ))}
        </ul>
        <p
          role="status"
          className="border-t border-line px-4 py-2.5 text-xs text-muted empty:hidden"
        >
          {status}
        </p>
      </dialog>
    </>
  );
}

function statusText(state: {
  snapshot: SearchSnapshot;
  query: string;
  searching: boolean;
  failure: string | null;
  count: number | null;
}): string {
  const { snapshot, query, searching, failure, count } = state;
  if (snapshot.status === 'failed') {
    return `Search couldn’t start on this device (${snapshot.problem ?? 'unknown error'}).`;
  }
  if (failure !== null) return `The search failed (${failure}).`;
  if (snapshot.status === 'loading') {
    return 'Getting search ready. The first time, this device downloads the search model (about 20 MB); your notes never leave it.';
  }
  const indexing = snapshot.status === 'indexing' ? ' Still indexing your notes.' : '';
  const problem = snapshot.problem === null ? '' : ` ${snapshot.problem}`;
  if (query === '') return `Searches run on this device.${indexing}${problem}`;
  if (searching || count === null) return `Searching…${indexing}`;
  if (count === 0) return `No matching notes.${indexing}${problem}`;
  return `${String(count)} ${count === 1 ? 'result' : 'results'}.${indexing}${problem}`;
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 shrink-0 text-muted">
      <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="m13.2 13.2 3.8 3.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
