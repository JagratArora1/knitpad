import type { Page } from '@playwright/test';

/**
 * Reads a page's note through `window.__knitpad` (D44), which only the e2e build has
 * (KNITPAD_TEST_HOOK=1). The shape mirrors apps/web/src/lib/test-hook/knitpad-test-hook.ts.
 */
export interface NoteSnapshot {
  json: { content: string; meta: Record<string, unknown> };
  /** Equal hashes mean the two copies hold the same set of changes. */
  hash: string;
}

interface Hook {
  currentNote: () => string | null;
  noteJson: () => Promise<NoteSnapshot['json']>;
  stateVectorHash: () => Promise<string>;
  forceText: (text: string) => Promise<void>;
}

/** The open note's shared content, meta and state-vector hash. */
export function readNote(page: Page): Promise<NoteSnapshot> {
  return page.evaluate(async () => {
    const hook = (window as unknown as { __knitpad?: Hook }).__knitpad;
    if (hook === undefined) throw new Error('window.__knitpad is missing from the e2e build');
    return { json: await hook.noteJson(), hash: await hook.stateVectorHash() };
  });
}

/** The open note's doc name (`ws/<workspace>/note/<id>`). */
export async function currentNote(page: Page): Promise<string> {
  const name = await page.evaluate(() => {
    const hook = (window as unknown as { __knitpad?: Hook }).__knitpad;
    if (hook === undefined) throw new Error('window.__knitpad is missing from the e2e build');
    return hook.currentNote();
  });
  if (name === null) throw new Error(`no note is open at ${page.url()}`);
  return name;
}

/**
 * Writes a paragraph straight into the open note's Y.Doc, past the editor and its read-only mode,
 * as a modified client could (M4, D51).
 */
export function forceText(page: Page, text: string): Promise<void> {
  return page.evaluate(async (value) => {
    const hook = (window as unknown as { __knitpad?: Hook }).__knitpad;
    if (hook === undefined) throw new Error('window.__knitpad is missing from the e2e build');
    await hook.forceText(value);
  }, text);
}
