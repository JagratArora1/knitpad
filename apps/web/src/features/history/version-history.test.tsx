import type { VersionInfo } from '@knitpad/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { VersionRequestError, type VersionSource } from '../../lib/versions/version-source.ts';
import { VersionHistory } from './version-history.tsx';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** An in-memory version source whose "states" are just encoded text. */
function fakeSource(versions: (VersionInfo & { text: string })[]) {
  const listeners = new Set<() => void>();
  const stored = [...versions];
  const source = {
    list: vi.fn(() =>
      Promise.resolve(
        stored.map(({ id, kind, label, createdAt }) => ({ id, kind, label, createdAt })),
      ),
    ),
    create: vi.fn((label: string) => {
      const version: VersionInfo = { id: `named-${label}`, kind: 'named', label, createdAt: 3_000 };
      stored.unshift({ ...version, text: 'now' });
      for (const listener of listeners) listener();
      return Promise.resolve(version);
    }),
    get: vi.fn((id: string) => {
      const found = stored.find((version) => version.id === id);
      return Promise.resolve(found === undefined ? null : encoder.encode(found.text));
    }),
    subscribe: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
  } satisfies VersionSource;
  return source;
}

const VERSIONS = [
  { id: 'version-2', kind: 'named', label: 'Before review', createdAt: 2_000, text: 'reviewed' },
  { id: 'version-1', kind: 'auto', label: null, createdAt: 1_000, text: 'first draft' },
] satisfies (VersionInfo & { text: string })[];

function setup(
  options: {
    source?: VersionSource;
    readOnly?: boolean;
    restore?: (state: Uint8Array) => boolean;
  } = {},
) {
  const source = options.source ?? fakeSource(VERSIONS);
  const restore = vi.fn<(state: Uint8Array) => boolean>(options.restore ?? (() => true));
  render(
    <VersionHistory
      source={source}
      what="board"
      readOnly={options.readOnly ?? false}
      preview={(state) => <p>Preview: {decoder.decode(state)}</p>}
      restore={restore}
    />,
  );
  return { source, restore, user: userEvent.setup() };
}

describe('version history', () => {
  it('lists versions newest first, previews one, and restores it after asking', async () => {
    const { restore, user } = setup();
    await user.click(screen.getByRole('button', { name: 'History' }));
    const dialog = screen.getByRole('dialog', { name: 'Version history' });
    const list = await within(dialog).findByRole('list', { name: 'Versions' });
    const items = within(list).getAllByRole('button');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Before review'),
      expect.stringContaining('Automatic'),
    ]);

    await user.click(items[1] as HTMLElement);
    expect(items[1]).toHaveAttribute('aria-pressed', 'true');
    expect(await within(dialog).findByText('Preview: first draft')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Restore this version' }));
    const confirm = within(dialog).getByRole('group', { name: 'Confirm restore' });
    expect(confirm).toHaveTextContent('Restore “Automatic”?');
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(restore).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Restore this version' }));
    const restoreButton = within(dialog).getByRole('button', { name: 'Restore' });
    expect(restoreButton).toHaveFocus();
    await user.click(restoreButton);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(decoder.decode(restore.mock.calls[0]?.[0])).toBe('first draft');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // A moment after the dialog closes, so NVDA's focus change doesn't cancel it (D67).
    expect(screen.getByRole('status')).toHaveTextContent('');
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Version restored. Undo takes it back.'),
    );
  });

  it('names the current state as a version', async () => {
    const source = fakeSource(VERSIONS);
    const { user } = setup({ source });
    await user.click(screen.getByRole('button', { name: 'History' }));
    const dialog = screen.getByRole('dialog', { name: 'Version history' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name this version' }), 'Launch');
    await user.click(within(dialog).getByRole('button', { name: 'Save version' }));
    expect(source.create).toHaveBeenCalledWith('Launch');
    const list = within(dialog).getByRole('list', { name: 'Versions' });
    expect(await within(list).findByRole('button', { name: /Launch/ })).toBeVisible();
    expect(within(dialog).getByRole('textbox', { name: 'Name this version' })).toHaveValue('');
  });

  it('lets viewers look but not name or restore', async () => {
    const { user } = setup({ readOnly: true });
    await user.click(screen.getByRole('button', { name: 'History' }));
    const dialog = screen.getByRole('dialog', { name: 'Version history' });
    expect(within(dialog).queryByRole('textbox', { name: 'Name this version' })).toBeNull();
    await user.click(await within(dialog).findByRole('button', { name: /Before review/ }));
    expect(await within(dialog).findByText('Preview: reviewed')).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: 'Restore this version' })).toBeNull();
  });

  it('says why when versions can’t be reached', async () => {
    const offline = fakeSource(VERSIONS);
    offline.list.mockImplementation(() => Promise.reject(new VersionRequestError('offline')));
    const first = setup({ source: offline });
    await first.user.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Version history needs the sync server.',
    );
  });

  it('keeps the dialog open with a message when the restore fails', async () => {
    const { user } = setup({ restore: () => false });
    await user.click(screen.getByRole('button', { name: 'History' }));
    const dialog = screen.getByRole('dialog', { name: 'Version history' });
    await user.click(await within(dialog).findByRole('button', { name: /Automatic/ }));
    await user.click(await within(dialog).findByRole('button', { name: 'Restore this version' }));
    await user.click(within(dialog).getByRole('button', { name: 'Restore' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'This version couldn’t be restored.',
    );
  });
});
