/**
 * Tells the user when the app is ready to work offline, and when a new version is waiting. The
 * service worker is registered with `registerType: 'prompt'`, so an update never reloads the page
 * by itself (it would interrupt typing): the user chooses when.
 */
export function UpdatePrompt({
  needRefresh,
  offlineReady,
  onUpdate,
  onDismiss,
}: {
  needRefresh: boolean;
  offlineReady: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}) {
  if (!needRefresh && !offlineReady) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-10 max-w-sm space-y-3 rounded-lg border border-stone-300 bg-white p-4 text-sm text-stone-900 shadow-lg dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
    >
      <p>
        {needRefresh
          ? 'A new version of knitpad is available.'
          : 'knitpad is ready to work offline.'}
      </p>
      <div className="flex gap-2">
        {needRefresh && (
          <button
            type="button"
            onClick={onUpdate}
            className="rounded-md bg-amber-300 px-3 py-1.5 font-medium text-stone-950 hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500"
          >
            Reload to update
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md px-3 py-1.5 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-amber-500 dark:hover:bg-stone-800"
        >
          {needRefresh ? 'Later' : 'OK'}
        </button>
      </div>
    </div>
  );
}
