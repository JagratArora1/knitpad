import { describe, expect, it } from 'vitest';
import { historyCommand } from './undo-shortcut.ts';

function press(
  key: string,
  options: Partial<Omit<KeyboardEvent, 'key'>> & { target?: EventTarget | null } = {},
) {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    target: document.body,
    ...options,
  };
}

function element(html: string, selector: string): Element {
  document.body.innerHTML = html;
  const found = document.querySelector(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
}

describe('historyCommand', () => {
  it.each([
    ['Ctrl+Z', press('z', { ctrlKey: true }), 'undo'],
    ['Cmd+Z', press('z', { metaKey: true }), 'undo'],
    ['Ctrl+Shift+Z', press('Z', { ctrlKey: true, shiftKey: true }), 'redo'],
    ['Cmd+Shift+Z', press('Z', { metaKey: true, shiftKey: true }), 'redo'],
    ['Ctrl+Y', press('y', { ctrlKey: true }), 'redo'],
  ] as const)('%s → %s', (_, event, command) => {
    expect(historyCommand(event)).toBe(command);
  });

  it.each([
    ['Z alone', press('z')],
    ['Ctrl+Alt+Z', press('z', { ctrlKey: true, altKey: true })],
    ['Ctrl+Shift+Y', press('y', { ctrlKey: true, shiftKey: true })],
    ['Ctrl+X', press('x', { ctrlKey: true })],
    ['a press already handled', press('z', { ctrlKey: true, defaultPrevented: true })],
  ])('ignores %s', (_, event) => {
    expect(historyCommand(event)).toBeNull();
  });

  it.each([
    ['a text input', '<input type="text">', 'input'],
    ['an input with no type', '<input>', 'input'],
    ['a search box', '<input type="search">', 'input'],
    ['a textarea', '<textarea></textarea>', 'textarea'],
    ['an editable region', '<div contenteditable="true"><p>x</p></div>', 'p'],
    ['a dialog', '<div role="dialog"><button>OK</button></div>', 'button'],
  ])('leaves presses in %s alone', (_, html, selector) => {
    const target = element(html, selector);
    expect(historyCommand(press('z', { ctrlKey: true, target }))).toBeNull();
  });

  it.each([
    ['a button', '<button>Move a</button>', 'button'],
    ['a checkbox', '<input type="checkbox">', 'input'],
    ['a region marked not editable', '<div contenteditable="false"><p>x</p></div>', 'p'],
  ])('acts on presses in %s', (_, html, selector) => {
    const target = element(html, selector);
    expect(historyCommand(press('z', { ctrlKey: true, target }))).toBe('undo');
  });
});
