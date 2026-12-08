import { RedoIcon, UndoIcon } from '../../components/undo-redo-icons.tsx';
import type { HistoryCommand } from './undo-shortcut.ts';

const BUTTONS = [
  {
    command: 'undo',
    label: 'Undo',
    title: 'Undo (Ctrl+Z)',
    shortcuts: 'Control+Z Meta+Z',
    icon: <UndoIcon />,
  },
  {
    command: 'redo',
    label: 'Redo',
    title: 'Redo (Ctrl+Shift+Z)',
    shortcuts: 'Control+Shift+Z Meta+Shift+Z Control+Y',
    icon: <RedoIcon />,
  },
] as const;

/** Undo and redo for the board: this person's own changes only (M5, D53). */
export function UndoButtons({
  canUndo,
  canRedo,
  onCommand,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onCommand: (command: HistoryCommand) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Undo and redo"
      className="flex w-fit items-center gap-0.5 rounded-2xl border border-line bg-surface/85 p-1.5 shadow-soft"
    >
      {BUTTONS.map((button) => {
        const enabled = button.command === 'undo' ? canUndo : canRedo;
        return (
          <button
            key={button.command}
            type="button"
            aria-label={button.label}
            title={button.title}
            aria-keyshortcuts={button.shortcuts}
            // aria-disabled, not disabled: after the last undo, focus stays on the button instead
            // of dropping to the page, and a screen reader still announces it as unavailable.
            aria-disabled={enabled ? undefined : true}
            onClick={() => {
              if (enabled) onCommand(button.command);
            }}
            className="kp-press grid size-9 place-items-center rounded-xl text-muted hover:bg-raised hover:text-ink aria-disabled:opacity-35 aria-disabled:hover:bg-transparent"
          >
            {button.icon}
          </button>
        );
      })}
    </div>
  );
}
