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
      className="kp-enter fixed bottom-5 right-5 z-40 max-w-sm space-y-3 rounded-2xl border border-line bg-surface/95 p-4 text-sm text-ink shadow-lift backdrop-blur-xl"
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
            className="kp-press rounded-xl bg-accent px-3.5 py-2 font-semibold text-on-accent shadow-soft hover:shadow-lift"
          >
            Reload to update
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="kp-press rounded-xl px-3.5 py-2 font-medium text-muted hover:bg-raised hover:text-ink"
        >
          {needRefresh ? 'Later' : 'OK'}
        </button>
      </div>
    </div>
  );
}
