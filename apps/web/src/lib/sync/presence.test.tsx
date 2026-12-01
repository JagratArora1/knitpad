import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { PeopleInNote } from '../../features/editor/people-in-note.tsx';
import { noteExtensions } from '../../features/editor/extensions.ts';
import { IDENTITY_KEY, localIdentity, PRESENCE_COLORS, randomIdentity } from './identity.ts';
import { peersFrom } from './presence.ts';

/** An awareness for "me" that has received the states of `others`. */
function awarenessWith(
  me: { id: string; name: string; color: string },
  others: Record<string, unknown>[],
): Awareness {
  const mine = new Awareness(new Y.Doc());
  mine.setLocalStateField('user', me);
  for (const state of others) {
    const theirs = new Awareness(new Y.Doc());
    theirs.setLocalState(state);
    applyAwarenessUpdate(mine, encodeAwarenessUpdate(theirs, [theirs.clientID]), 'remote');
  }
  return mine;
}

const ME = { id: 'me', name: 'Jade Heron', color: '#047857' };

describe('identity', () => {
  it('is a friendly name and a palette colour, remembered per browser', () => {
    const identity = randomIdentity('dev-1', () => 0.5);
    expect(identity.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    expect(PRESENCE_COLORS).toContain(identity.color);
    localStorage.removeItem(IDENTITY_KEY);
    const first = localIdentity();
    expect(localIdentity()).toEqual(first);
  });

  it('replaces a stored identity that has been tampered with', () => {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify({ id: 'x', name: 'Evil', color: 'red' }));
    expect(PRESENCE_COLORS).toContain(localIdentity().color);
  });
});

describe('peers', () => {
  it('lists the other people once each, sorted, without me or malformed states', () => {
    const awareness = awarenessWith(ME, [
      { user: { id: 'b', name: 'Saffron Wren', color: '#be123c' } },
      { user: { id: 'a', name: 'Cobalt Fox', color: '#1d4ed8' } },
      { user: { id: 'a', name: 'Cobalt Fox', color: '#1d4ed8' } }, // a second tab
      { user: { id: 'me', name: 'Jade Heron', color: '#047857' } }, // my other tab
      { user: { name: 'No id' } },
      { cursor: null },
    ]);
    expect(peersFrom(awareness).map((peer) => peer.name)).toEqual(['Cobalt Fox', 'Saffron Wren']);
  });

  it('caps names and drops a colour that is not a hex colour', () => {
    const awareness = awarenessWith(ME, [
      { user: { id: 'z', name: 'x'.repeat(200), color: 'url(javascript:alert(1))' } },
    ]);
    const [peer] = peersFrom(awareness);
    expect(peer?.name).toHaveLength(80);
    expect(peer?.color).toBe('#57534e');
  });
});

describe('PeopleInNote', () => {
  it('renders nothing alone, and labelled avatars with company', () => {
    const { container, rerender } = render(<PeopleInNote awareness={awarenessWith(ME, [])} />);
    expect(container).toBeEmptyDOMElement();
    rerender(
      <PeopleInNote
        awareness={awarenessWith(ME, [{ user: { id: 'a', name: 'Cobalt Fox', color: '#1d4ed8' } }])}
      />,
    );
    expect(screen.getByText('Cobalt Fox is here')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'People in this note' });
    expect(within(list).getByRole('img', { name: 'Cobalt Fox' })).toHaveTextContent('CF');
  });
});

describe('remote carets', () => {
  it('adds the caret extension only while the note syncs', () => {
    const doc = new Y.Doc();
    const names = (extensions: { name: string }[]) => extensions.map((e) => e.name);
    expect(names(noteExtensions(doc))).not.toContain('collaborationCaret');
    expect(names(noteExtensions(doc, awarenessWith(ME, [])))).toContain('collaborationCaret');
  });
});
