import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Fragment, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

interface ToolbarAction {
  label: string;
  /** Drawn on the button; the label is its accessible name and its tooltip. */
  icon: ReactNode;
  shortcut?: string;
  /** Starts a new visual group (a thin divider before it). */
  group?: boolean;
  run: (editor: Editor) => void;
  /** For toggles: whether the format is on at the cursor (drives aria-pressed). */
  isActive?: (editor: Editor) => boolean;
  canRun?: (editor: Editor) => boolean;
}

/** 20 px line icons on a 24 px grid; decorative (the button's label names it). */
function Icon({ children }: { children: ReactNode }) {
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
      {children}
    </svg>
  );
}

const ACTIONS: readonly ToolbarAction[] = [
  {
    label: 'Bold',
    icon: (
      <Icon>
        <path d="M7 5h6.5a3.5 3.5 0 0 1 0 7H7zM7 12h7.5a3.5 3.5 0 0 1 0 7H7z" />
      </Icon>
    ),
    shortcut: 'Control+B',
    run: (e) => e.chain().focus().toggleBold().run(),
    isActive: (e) => e.isActive('bold'),
  },
  {
    label: 'Italic',
    icon: (
      <Icon>
        <path d="M14 5h5M5 19h5M15 5 9 19" />
      </Icon>
    ),
    shortcut: 'Control+I',
    run: (e) => e.chain().focus().toggleItalic().run(),
    isActive: (e) => e.isActive('italic'),
  },
  {
    label: 'Strikethrough',
    icon: (
      <Icon>
        <path d="M4 12h16M16 7a4 3 0 0 0-4-2c-2.5 0-4 1.3-4 3 0 1.4 1 2.3 3 3M8 17a4 3 0 0 0 4 2c2.5 0 4-1.3 4-3" />
      </Icon>
    ),
    run: (e) => e.chain().focus().toggleStrike().run(),
    isActive: (e) => e.isActive('strike'),
  },
  {
    label: 'Inline code',
    icon: (
      <Icon>
        <path d="m9 8-4 4 4 4M15 8l4 4-4 4" />
      </Icon>
    ),
    run: (e) => e.chain().focus().toggleCode().run(),
    isActive: (e) => e.isActive('code'),
  },
  {
    label: 'Heading',
    group: true,
    icon: (
      <Icon>
        <path d="M5 5v14M13 5v14M5 12h8M17 19h3M17 13.5a1.8 1.8 0 1 1 3 1.4L17 19" />
      </Icon>
    ),
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
    isActive: (e) => e.isActive('heading', { level: 2 }),
  },
  {
    label: 'Subheading',
    icon: (
      <Icon>
        <path d="M5 5v14M13 5v14M5 12h8M17 13a1.6 1.6 0 1 1 1.6 2 1.6 1.6 0 1 1-1.6 2.6" />
      </Icon>
    ),
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
    isActive: (e) => e.isActive('heading', { level: 3 }),
  },
  {
    label: 'Bulleted list',
    group: true,
    icon: (
      <Icon>
        <path d="M10 6h10M10 12h10M10 18h10" />
        <circle cx="5" cy="6" r="1" fill="currentColor" />
        <circle cx="5" cy="12" r="1" fill="currentColor" />
        <circle cx="5" cy="18" r="1" fill="currentColor" />
      </Icon>
    ),
    run: (e) => e.chain().focus().toggleBulletList().run(),
    isActive: (e) => e.isActive('bulletList'),
  },
  {
    label: 'Numbered list',
    icon: (
      <Icon>
        <path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1V9M4 15.5a1.5 1.5 0 1 1 2.6 1L4 19.5h3" />
      </Icon>
    ),
    run: (e) => e.chain().focus().toggleOrderedList().run(),
    isActive: (e) => e.isActive('orderedList'),
  },
  {
    label: 'Quote',
    icon: (
      <Icon>
        <path d="M7 7h4v5c0 2.5-1.5 4-4 5M14 7h4v5c0 2.5-1.5 4-4 5" />
      </Icon>
    ),
    run: (e) => e.chain().focus().toggleBlockquote().run(),
    isActive: (e) => e.isActive('blockquote'),
  },
  {
    label: 'Code block',
    icon: (
      <Icon>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="m10 10-2 2 2 2M14 10l2 2-2 2" />
      </Icon>
    ),
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
    isActive: (e) => e.isActive('codeBlock'),
  },
  {
    label: 'Undo',
    group: true,
    icon: (
      <Icon>
        <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
      </Icon>
    ),
    shortcut: 'Control+Z',
    run: (e) => e.chain().focus().undo().run(),
    canRun: (e) => e.can().undo(),
  },
  {
    label: 'Redo',
    icon: (
      <Icon>
        <path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
      </Icon>
    ),
    shortcut: 'Control+Y',
    run: (e) => e.chain().focus().redo().run(),
    canRun: (e) => e.can().redo(),
  },
];

/**
 * The formatting toolbar: one tab stop, arrow keys between buttons (the WAI-ARIA toolbar pattern),
 * toggles report their state with aria-pressed. It floats above the note while scrolling.
 */
export function FormattingToolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      ACTIONS.map((action) => ({
        active: action.isActive?.(e) ?? null,
        enabled: action.canRun?.(e) ?? true,
      })),
  });
  const [focusIndex, setFocusIndex] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const last = ACTIONS.length - 1;
    const moves: Record<string, number> = {
      ArrowRight: focusIndex === last ? 0 : focusIndex + 1,
      ArrowLeft: focusIndex === 0 ? last : focusIndex - 1,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setFocusIndex(next);
    buttons.current[next]?.focus();
  }

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      aria-controls="note-content"
      onKeyDown={onKeyDown}
      className="sticky top-[4.25rem] z-20 flex w-fit max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto [scrollbar-width:none] sm:flex-wrap rounded-2xl border border-line bg-surface/85 p-1.5 shadow-soft backdrop-blur-xl"
    >
      {ACTIONS.map((action, index) => {
        const status = state[index];
        return (
          <Fragment key={action.label}>
            {action.group === true && <span aria-hidden="true" className="mx-1 h-5 w-px bg-line" />}
            <button
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              tabIndex={index === focusIndex ? 0 : -1}
              aria-label={action.label}
              title={
                action.shortcut
                  ? `${action.label} (${action.shortcut.replace('Control', 'Ctrl')})`
                  : action.label
              }
              aria-keyshortcuts={action.shortcut}
              aria-pressed={status?.active ?? undefined}
              // aria-disabled, not disabled: a toolbar button stays focusable, so arrow keys can
              // reach it and a screen reader still announces it as unavailable.
              aria-disabled={status?.enabled === false ? true : undefined}
              onFocus={() => setFocusIndex(index)}
              onClick={() => {
                if (status?.enabled !== false) action.run(editor);
              }}
              className="kp-press grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-raised hover:text-ink aria-disabled:opacity-35 aria-disabled:hover:bg-transparent aria-pressed:bg-ink aria-pressed:text-canvas"
            >
              {action.icon}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}
