import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useRef, useState, type KeyboardEvent } from 'react';

interface ToolbarAction {
  label: string;
  /** Shown on the button; the label is its accessible name. */
  text: string;
  shortcut?: string;
  run: (editor: Editor) => void;
  /** For toggles: whether the format is on at the cursor (drives aria-pressed). */
  isActive?: (editor: Editor) => boolean;
  canRun?: (editor: Editor) => boolean;
}

const ACTIONS: readonly ToolbarAction[] = [
  {
    label: 'Bold',
    text: 'B',
    shortcut: 'Control+B',
    run: (e) => e.chain().focus().toggleBold().run(),
    isActive: (e) => e.isActive('bold'),
  },
  {
    label: 'Italic',
    text: 'I',
    shortcut: 'Control+I',
    run: (e) => e.chain().focus().toggleItalic().run(),
    isActive: (e) => e.isActive('italic'),
  },
  {
    label: 'Strikethrough',
    text: 'S',
    run: (e) => e.chain().focus().toggleStrike().run(),
    isActive: (e) => e.isActive('strike'),
  },
  {
    label: 'Inline code',
    text: '</>',
    run: (e) => e.chain().focus().toggleCode().run(),
    isActive: (e) => e.isActive('code'),
  },
  {
    label: 'Heading',
    text: 'H2',
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
    isActive: (e) => e.isActive('heading', { level: 2 }),
  },
  {
    label: 'Subheading',
    text: 'H3',
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
    isActive: (e) => e.isActive('heading', { level: 3 }),
  },
  {
    label: 'Bulleted list',
    text: '•',
    run: (e) => e.chain().focus().toggleBulletList().run(),
    isActive: (e) => e.isActive('bulletList'),
  },
  {
    label: 'Numbered list',
    text: '1.',
    run: (e) => e.chain().focus().toggleOrderedList().run(),
    isActive: (e) => e.isActive('orderedList'),
  },
  {
    label: 'Quote',
    text: '“',
    run: (e) => e.chain().focus().toggleBlockquote().run(),
    isActive: (e) => e.isActive('blockquote'),
  },
  {
    label: 'Code block',
    text: '{ }',
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
    isActive: (e) => e.isActive('codeBlock'),
  },
  {
    label: 'Undo',
    text: '↶',
    shortcut: 'Control+Z',
    run: (e) => e.chain().focus().undo().run(),
    canRun: (e) => e.can().undo(),
  },
  {
    label: 'Redo',
    text: '↷',
    shortcut: 'Control+Y',
    run: (e) => e.chain().focus().redo().run(),
    canRun: (e) => e.can().redo(),
  },
];

/**
 * The formatting toolbar: one tab stop, arrow keys between buttons (the WAI-ARIA toolbar pattern),
 * toggles report their state with aria-pressed.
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
      className="flex flex-wrap gap-1 rounded-md border border-stone-200 p-1 dark:border-stone-800"
    >
      {ACTIONS.map((action, index) => {
        const status = state[index];
        return (
          <button
            key={action.label}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            tabIndex={index === focusIndex ? 0 : -1}
            aria-label={action.label}
            aria-keyshortcuts={action.shortcut}
            aria-pressed={status?.active ?? undefined}
            // aria-disabled, not disabled: a toolbar button stays focusable, so arrow keys can
            // reach it and a screen reader still announces it as unavailable.
            aria-disabled={status?.enabled === false ? true : undefined}
            onFocus={() => setFocusIndex(index)}
            onClick={() => {
              if (status?.enabled !== false) action.run(editor);
            }}
            className="min-w-9 rounded px-2 py-1 font-mono text-sm hover:bg-stone-200 focus-visible:outline-2 focus-visible:outline-amber-500 aria-disabled:opacity-40 aria-pressed:bg-stone-800 aria-pressed:text-stone-50 dark:hover:bg-stone-800 dark:aria-pressed:bg-stone-200 dark:aria-pressed:text-stone-950"
          >
            <span aria-hidden="true">{action.text}</span>
          </button>
        );
      })}
    </div>
  );
}
