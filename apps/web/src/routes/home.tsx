import { Link, useLoaderData } from '@tanstack/react-router';

export function HomePage() {
  const { workspaceId } = useLoaderData({ from: '/' });
  return (
    <section aria-labelledby="home-title" className="space-y-4">
      <h1 id="home-title" className="text-3xl font-bold tracking-tight">
        knitpad
      </h1>
      <p className="max-w-prose text-stone-700 dark:text-stone-300">
        Local-first collaborative notes and boards. Your edits live on your device first and merge
        with everyone else&apos;s when you reconnect.
      </p>
      <Link
        to="/w/$workspaceId"
        params={{ workspaceId }}
        className="inline-block rounded-md bg-amber-300 px-4 py-2 font-medium text-stone-950 hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500"
      >
        Open my notes
      </Link>
      <p className="text-sm text-stone-600 dark:text-stone-400">
        In development: notes work in this browser, online or offline. Boards, sharing and live
        collaboration arrive in later milestones.
      </p>
      {/* No sync server is deployed yet (planned for M8), so every build is local-only.
          M2 replaces this line with the live connection status. */}
      <p className="text-sm text-stone-600 dark:text-stone-400">
        Sync isn&apos;t available yet. This build runs local-only, in your browser.
      </p>
    </section>
  );
}
