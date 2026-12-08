/**
 * The note and board routes load their components lazily (M7, D59). In jsdom the first import of
 * the editor can take longer than Testing Library's one-second `findBy` wait, so test files that
 * render the app import both first; the router's own import then resolves at once.
 */
export async function preloadLazyRoutes(): Promise<void> {
  await Promise.all([
    import('../features/editor/note-page.tsx'),
    import('../features/board/board-page.tsx'),
  ]);
}
