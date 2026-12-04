import { Link, useLoaderData } from '@tanstack/react-router';
import { useAccount } from '../features/account/use-account.ts';
import { SyncedWorkspaces } from '../features/workspace/synced-workspaces.tsx';

const FEATURES = [
  {
    title: 'Works offline',
    text: 'Notes live in your browser first. Write on a plane; nothing waits for a server.',
    status: 'Working now',
    ready: true,
  },
  {
    title: 'Merges without conflicts',
    text: 'Edits from every device combine with CRDTs (Yjs). No “which version wins?” dialogs.',
    status: 'Coming with sync',
    ready: false,
  },
  {
    title: 'Live together',
    text: 'See who else is in a note, their cursor and their typing, as it happens.',
    status: 'Coming with sync',
    ready: false,
  },
] as const;

export function HomePage() {
  const { workspaceId } = useLoaderData({ from: '/' });
  const { state } = useAccount();
  return (
    <div className="space-y-16 sm:space-y-24">
      <section
        aria-labelledby="home-title"
        className="grid items-center gap-12 pt-4 lg:grid-cols-[1.15fr_0.85fr] lg:pt-10"
      >
        <div className="space-y-7">
          <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-3 py-1 text-xs font-medium text-muted shadow-soft">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
            Local-first notes · works offline
          </p>
          <div className="space-y-4">
            <h1
              id="home-title"
              className="font-display text-6xl font-semibold tracking-tight sm:text-7xl"
            >
              knitpad
            </h1>
            <p className="max-w-xl text-xl leading-relaxed text-muted sm:text-2xl">
              Notes that live on your device first and{' '}
              <span className="text-ink">knit together</span> with everyone else&apos;s when you
              reconnect.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/w/$workspaceId"
              params={{ workspaceId }}
              className="kp-press group inline-flex items-center gap-2 rounded-xl bg-ink px-5 py-3 font-medium text-canvas shadow-lift hover:shadow-[0_22px_44px_-18px_rgb(28_25_23_/_0.45)]"
            >
              Open my notes
              <span
                aria-hidden="true"
                className="transition-transform duration-200 ease-out group-hover:translate-x-1"
              >
                →
              </span>
            </Link>
            <p className="text-sm text-muted">No account. Nothing to install.</p>
          </div>
          <div className="space-y-1 text-sm text-muted">
            <p>In development: notes work in this browser, online or offline.</p>
            {/* Production has no sync server until M8, so it is local-only and has no accounts. */}
            {state === null ? (
              <p>Sync isn&apos;t available yet. This build runs local-only, in your browser.</p>
            ) : state.user === null ? (
              <p>
                <Link
                  to="/sign-in"
                  search={{}}
                  className="font-medium text-accent-strong underline-offset-4 hover:underline"
                >
                  Sign in
                </Link>{' '}
                to sync your workspaces across devices.
              </p>
            ) : (
              <p>Signed in as {state.user.name}. Published workspaces sync across your devices.</p>
            )}
          </div>
        </div>
        <KnitIllustration />
      </section>

      <SyncedWorkspaces currentId={workspaceId} />

      <section aria-labelledby="features-title" className="space-y-6">
        <h2 id="features-title" className="sr-only">
          What knitpad does
        </h2>
        <ul className="grid gap-4 sm:grid-cols-3">
          {FEATURES.map((feature) => {
            // A build with a sync server (state !== null) has sync and accounts working.
            const ready = feature.ready || state !== null;
            return (
              <li
                key={feature.title}
                className="kp-enter rounded-2xl border border-line bg-surface/80 p-6 shadow-soft backdrop-blur"
              >
                <p
                  className={`text-xs font-semibold uppercase tracking-wider ${ready ? 'text-success' : 'text-muted'}`}
                >
                  {feature.ready || state === null ? feature.status : 'Working with sync'}
                </p>
                <h3 className="mt-3 text-lg font-semibold tracking-tight">{feature.title}</h3>
                <p className="mt-2 leading-relaxed text-muted">{feature.text}</p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** Three yarn strokes on a soft card, drawn in on load (off under reduced motion). */
function KnitIllustration() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-[17rem] sm:max-w-sm">
      <div className="absolute -inset-6 rounded-[2rem] bg-accent/20 blur-3xl" />
      <div className="relative rotate-[-2deg] rounded-[1.75rem] sm:rotate-[-3deg] border border-line bg-surface p-8 shadow-lift">
        <div className="mb-6 flex gap-1.5">
          <span className="size-2.5 rounded-full bg-line" />
          <span className="size-2.5 rounded-full bg-line" />
          <span className="size-2.5 rounded-full bg-line" />
        </div>
        <svg viewBox="0 0 64 44" className="kp-knit w-full text-accent">
          <path
            d="M6 8c10 0 10 10 26 10S48 8 58 8"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M6 22c10 0 10 10 26 10s16-10 26-10"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M6 36c10 0 10 10 26 10s16-10 26-10"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </svg>
        <div className="mt-6 space-y-2">
          <div className="h-2.5 w-3/4 rounded-full bg-line" />
          <div className="h-2.5 w-1/2 rounded-full bg-line" />
        </div>
      </div>
    </div>
  );
}
