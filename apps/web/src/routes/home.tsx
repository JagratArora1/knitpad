export function HomePage() {
  return (
    <section aria-labelledby="home-title" className="space-y-4">
      <h1 id="home-title" className="text-3xl font-bold tracking-tight">
        knitpad
      </h1>
      <p className="max-w-prose text-stone-700 dark:text-stone-300">
        Local-first collaborative notes and boards. Your edits live on your device first and merge
        with everyone else&apos;s when you reconnect.
      </p>
      <p className="text-sm text-stone-600 dark:text-stone-400">
        In development: this is the milestone M0 scaffold. The editor arrives in M1.
      </p>
      {/* No sync server is deployed yet (planned for M8), so every build is local-only.
          M2 replaces this line with the live connection status. */}
      <p className="text-sm text-stone-600 dark:text-stone-400">
        Sync isn&apos;t available yet. This build runs local-only, in your browser.
      </p>
    </section>
  );
}
