import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { createLocalStore, type PersistenceFactory } from './local-store.ts';
import { LocalStoreProvider } from './local-store-provider.tsx';
import { useYDoc } from './use-y-doc.ts';

const NOTE = 'ws/workspace-01/note/note-0001';
const OTHER = 'ws/workspace-01/note/note-0002';

/** A persistence whose load the test finishes (or fails) by hand, counting opens and closes. */
function controlledPersistence() {
  const created: string[] = [];
  const destroyed: string[] = [];
  const pending = new Map<string, { resolve: () => void; reject: (error: Error) => void }>();
  const factory: PersistenceFactory = (name) => {
    created.push(name);
    const whenSynced = new Promise<void>((resolve, reject) => {
      pending.set(name, { resolve, reject });
    });
    return {
      whenSynced,
      destroy: () => {
        destroyed.push(name);
      },
    };
  };
  return {
    factory,
    created,
    destroyed,
    load: (name: string) => pending.get(name)?.resolve(),
    fail: (name: string, error: Error) => pending.get(name)?.reject(error),
  };
}

function wrapperFor(factory: PersistenceFactory) {
  const store = createLocalStore(factory);
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <StrictMode>
        <LocalStoreProvider store={store}>{children}</LocalStoreProvider>
      </StrictMode>
    );
  };
}

describe('useYDoc', () => {
  it('opens one doc under StrictMode, loading first and ready once the stored state is applied', async () => {
    const p = controlledPersistence();
    const { result } = renderHook(() => useYDoc(NOTE), { wrapper: wrapperFor(p.factory) });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.doc).not.toBeNull());
    // StrictMode mounted, unmounted and mounted again: still one storage connection.
    expect(p.created).toEqual([NOTE]);
    expect(p.destroyed).toEqual([]);

    act(() => p.load(NOTE));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(p.created).toEqual([NOTE]);
  });

  it('shares the doc between components and closes it after the last one unmounts', async () => {
    const p = controlledPersistence();
    const Wrapper = wrapperFor(p.factory);
    function Probe({ label }: { label: string }) {
      const state = useYDoc(NOTE);
      return <p>{`${label}: ${state.status}`}</p>;
    }
    const view = render(
      <Wrapper>
        <Probe label="sidebar" />
        <Probe label="editor" />
      </Wrapper>,
    );
    act(() => p.load(NOTE));
    expect(await screen.findByText('sidebar: ready')).toBeInTheDocument();
    expect(screen.getByText('editor: ready')).toBeInTheDocument();
    expect(p.created).toEqual([NOTE]);

    view.unmount();
    await waitFor(() => expect(p.destroyed).toEqual([NOTE]));
  });

  it('reports storage that cannot open as an error state', async () => {
    const p = controlledPersistence();
    const { result } = renderHook(() => useYDoc(NOTE), { wrapper: wrapperFor(p.factory) });
    await waitFor(() => expect(result.current.doc).not.toBeNull());
    act(() => p.fail(NOTE, new Error('IndexedDB is unavailable')));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('IndexedDB is unavailable');
  });

  it('switches docs when the name changes and closes the previous one', async () => {
    const p = controlledPersistence();
    const { result, rerender } = renderHook(({ name }) => useYDoc(name), {
      wrapper: wrapperFor(p.factory),
      initialProps: { name: NOTE },
    });
    act(() => p.load(NOTE));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const first = result.current.doc;

    rerender({ name: OTHER });
    await waitFor(() => expect(result.current.doc).not.toBe(first));
    act(() => p.load(OTHER));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await waitFor(() => expect(p.destroyed).toEqual([NOTE]));
    expect(p.created).toEqual([NOTE, OTHER]);
  });

  it('needs a LocalStoreProvider', () => {
    expect(() => renderHook(() => useYDoc(NOTE))).toThrow('LocalStoreProvider');
  });
});
