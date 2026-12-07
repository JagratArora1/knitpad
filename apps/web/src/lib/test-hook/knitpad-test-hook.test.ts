import { NOTE_FIELDS } from '@knitpad/shared';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../crdt/origins.ts';
import { createLocalStore } from '../local-store/local-store.ts';
import { memoryPersistence } from '../local-store/memory-persistence.ts';
import { docWithClientId } from '../../test/yjs.ts';
import { createTestHook, noteNameFromPath, stateVectorKey } from './knitpad-test-hook.ts';

const WS = 'workspace-01';
const NOTE = 'note-0001';
const NAME = `ws/${WS}/note/${NOTE}`;

describe('window.__knitpad test hook (D44)', () => {
  it('maps the note route to its doc name, and nothing else', () => {
    expect(noteNameFromPath(`/w/${WS}/n/${NOTE}`)).toBe(NAME);
    expect(noteNameFromPath(`/w/${WS}/n/${NOTE}/`)).toBe(NAME);
    expect(noteNameFromPath(`/w/${WS}`)).toBeNull();
    expect(noteNameFromPath('/w/bad id/n/x')).toBeNull();
  });

  it('reads the open note, the same Y.Doc the editor uses', async () => {
    const store = createLocalStore(memoryPersistence());
    const open = store.openDoc(NAME);
    await open.whenSynced;
    open.doc.getXmlFragment(NOTE_FIELDS.content).insert(0, [new Y.XmlElement('paragraph')]);
    open.doc.getMap(NOTE_FIELDS.meta).set('title', 'Plan');

    const hook = createTestHook({
      localStore: store,
      sync: null,
      pathname: () => `/w/${WS}/n/${NOTE}`,
    });
    expect(hook.currentNote()).toBe(NAME);
    expect(await hook.noteJson()).toEqual({
      content: '<paragraph></paragraph>',
      meta: { title: 'Plan' },
    });
    expect(hook.syncState()).toBeNull();
    await open.destroy();
  });

  it('gives equal state-vector hashes exactly when docs hold the same changes', async () => {
    const a = docWithClientId(1);
    const b = docWithClientId(2);
    a.getText('t').insert(0, 'a');
    b.getText('t').insert(0, 'b');
    expect(stateVectorKey(a)).toBe('1:1');

    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    expect(stateVectorKey(a)).not.toBe(stateVectorKey(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(stateVectorKey(a)).toBe('1:1,2:1');
    expect(stateVectorKey(b)).toBe(stateVectorKey(a));

    const store = createLocalStore(memoryPersistence());
    const hook = createTestHook({ localStore: store, sync: null, pathname: () => '/' });
    const hash = await hook.stateVectorHash(NAME);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    await expect(hook.noteJson()).rejects.toThrow('no note is open');
  });

  it('forces a paragraph into the open note, in the live Y.Doc, with the local origin', async () => {
    const store = createLocalStore(memoryPersistence());
    const open = store.openDoc(NAME);
    await open.whenSynced;
    open.doc.getXmlFragment(NOTE_FIELDS.content).insert(0, [new Y.XmlElement('paragraph')]);
    const origins: unknown[] = [];
    open.doc.on('afterTransaction', (transaction: Y.Transaction) => {
      origins.push(transaction.origin);
    });

    const hook = createTestHook({
      localStore: store,
      sync: null,
      pathname: () => `/w/${WS}/n/${NOTE}`,
    });
    await hook.forceText('Forced');
    expect(open.doc.getXmlFragment(NOTE_FIELDS.content).toJSON()).toBe(
      '<paragraph></paragraph><paragraph>Forced</paragraph>',
    );
    expect(origins).toEqual([LOCAL_ORIGIN]);
    await open.destroy();
  });
});
