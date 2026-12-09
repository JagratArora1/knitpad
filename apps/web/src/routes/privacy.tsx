import type { ReactNode } from 'react';

/** When this policy last changed. Change it with the text (D52). */
export const PRIVACY_UPDATED = '9 December 2026';

/** Where people ask about their data: the portfolio's contact form (no address in code). */
export const CONTACT_URL = 'https://jagratarora.com/#contact';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="space-y-3 leading-relaxed text-muted [&_strong]:font-medium [&_strong]:text-ink">
        {children}
      </div>
    </section>
  );
}

function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5 marker:text-accent">{children}</ul>;
}

const contactLink = (
  <a
    href={CONTACT_URL}
    className="font-medium text-accent-strong underline-offset-4 hover:underline"
  >
    the contact form on jagratarora.com
  </a>
);

/**
 * What knitpad stores, where, and how to delete it (D52). Every statement here describes the code:
 * change the page in the same pull request as anything it describes.
 */
export function PrivacyPage() {
  return (
    <article
      aria-labelledby="privacy-title"
      className="kp-enter mx-auto max-w-2xl space-y-10 rounded-2xl border border-line bg-surface/85 p-6 shadow-soft backdrop-blur sm:p-10"
    >
      <header className="space-y-3">
        <h1 id="privacy-title" className="font-display text-4xl font-semibold tracking-tight">
          Privacy
        </h1>
        <p className="text-sm text-muted">Last updated {PRIVACY_UPDATED}</p>
        <p className="text-lg leading-relaxed text-muted">
          knitpad is a personal project by Jagrat Arora. It is local-first: your notes are saved in
          your browser, and nothing leaves your device unless you create an account and choose to
          sync or share.
        </p>
      </header>

      <Section id="privacy-hosts" title="Where knitpad runs">
        <p>
          The site is served by <strong>Vercel</strong>. The sync server runs on{' '}
          <strong>Fly.io</strong>, in the US (Virginia), and your browser connects to it only when
          you’re signed in or open a share link. Like any host, both see your IP address when your
          browser connects, and Vercel keeps the usual request logs (such as IP address and browser)
          needed to serve the site.
        </p>
      </Section>

      <Section id="privacy-device" title="On your device">
        <List>
          <li>
            <strong>Notes and boards</strong> are kept in your browser’s storage (IndexedDB), so
            they work offline.
          </li>
          <li>
            <strong>A few settings</strong> in local storage (their names start with{' '}
            <code>knitpad:</code>). They hold an ID for this browser, the name and colour others see
            when you edit together, your default workspace, who is signed in, and share links opened
            here.
          </li>
          <li>
            <strong>The app’s own files</strong> are cached so it opens offline. They hold no notes.
          </li>
        </List>
        <p>
          <strong>Sign out and clear this device</strong>, in the account menu, deletes all of it
          from this browser.
        </p>
      </Section>

      <Section id="privacy-account" title="If you create an account">
        <p>The sync server keeps:</p>
        <List>
          <li>
            <strong>Your name and email address.</strong>
          </li>
          <li>
            <strong>Your password, only as an argon2id hash.</strong> The password itself is never
            stored.
          </li>
          <li>
            <strong>With Google sign-in,</strong> Google’s ID for your account and the name and
            email Google shares. knitpad asks Google for nothing else and doesn’t store your photo.
          </li>
          <li>
            <strong>Sign-in sessions,</strong> stored only as hashes. A session ends after 30 days
            or when you sign out. Confirmation links expire after 24 hours, password-reset links
            after 1 hour.
          </li>
          <li>
            <strong>The workspaces you publish</strong> and their notes and boards, so they sync
            between your devices and with the people you share them with; who belongs to each and
            with what role; and the share links you create (only a hash of each).
          </li>
        </List>
        <p>
          This is stored in a Postgres database run by <strong>Neon</strong>, in AWS US East (Ohio),
          and handled by the sync server on Fly.io.
        </p>
        <p>
          Confirmation and password-reset emails are sent through <strong>Resend</strong>, which
          receives your email address and the message.
        </p>
        <p>
          Cookies: one sign-in cookie, which scripts on the page can’t read, and during Google
          sign-in a second one that expires after 10 minutes. There are no advertising or analytics
          cookies.
        </p>
      </Section>

      <Section id="privacy-sharing" title="Sharing and editing together">
        <p>
          While you’re in a note or board, the people in it see your name, colour and cursor. That
          presence isn’t stored. Anyone with a share link you created can open its workspace until
          you revoke the link or it expires. Revoking stops further access; it can’t take back what
          someone has already seen.
        </p>
      </Section>

      <Section id="privacy-not" title="What knitpad doesn’t do">
        <List>
          <li>No analytics, advertising or tracking.</li>
          <li>
            No selling or sharing of your data. It goes only to the services named on this page, to
            run knitpad.
          </li>
          <li>
            knitpad’s server logs record events such as errors and refused connections, with
            document IDs. They never record note contents, passwords, tokens or IP addresses.
          </li>
        </List>
      </Section>

      <Section id="privacy-delete" title="Deleting your data">
        <List>
          <li>
            <strong>On one device:</strong> account menu, then “Sign out and clear this device”.
          </li>
          <li>
            <strong>Your account and everything synced:</strong> account menu, then “Delete
            account”. It deletes, at once, your account, its sessions and sign-in links, and every
            workspace you published, with its notes, boards and history, and ends anyone’s access to
            them. Notes on your devices stay unless you also choose to delete them from that
            browser. Neon keeps a short restore history of the database, so deleted data leaves it
            within that window.
          </li>
          <li>
            <strong>Can’t sign in?</strong> Ask through {contactLink}, and your account will be
            deleted.
          </li>
          <li>
            <strong>A share link:</strong> revoke it in the Share dialog at any time.
          </li>
        </List>
      </Section>

      <Section id="privacy-contact" title="Questions and changes">
        <p>
          For any question or request about your data, use {contactLink}. If this page changes, the
          date at the top changes too.
        </p>
      </Section>
    </article>
  );
}
