/**
 * Sends account emails (verification, password reset). Two transports (D48):
 * - `resend`: Resend's HTTP API, called with `fetch` (no SDK), for real mail.
 * - `outbox`: keeps the last messages in memory for `GET /dev/outbox` (development and e2e only;
 *   refused in production by config.ts).
 *
 * Messages carry no text a stranger chose (no names), because a sign-up can name anyone's address.
 */
export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export interface Outbox extends Mailer {
  /** The kept messages, oldest first. */
  messages(): readonly (Mail & { sentAt: number })[];
}

const OUTBOX_SIZE = 50;

export function createOutbox(now: () => number = Date.now): Outbox {
  const kept: (Mail & { sentAt: number })[] = [];
  return {
    send(mail) {
      kept.push({ ...mail, sentAt: now() });
      if (kept.length > OUTBOX_SIZE) kept.splice(0, kept.length - OUTBOX_SIZE);
      return Promise.resolve();
    },
    messages: () => [...kept],
  };
}

export class MailError extends Error {
  override name = 'MailError';
}

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const RESEND_TIMEOUT_MS = 10_000;

export function createResendMailer(options: {
  apiKey: string;
  from: string;
  fetchImpl?: typeof fetch;
}): Mailer {
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async send(mail) {
      const response = await fetchImpl(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: options.from,
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      });
      if (!response.ok) {
        // The status is enough to act on; the body could echo the address, which isn't logged.
        throw new MailError(`Resend refused the message (${String(response.status)})`);
      }
    },
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function layout(heading: string, paragraphs: string[], action: { label: string; url: string }) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px">${escapeHtml(p)}</p>`).join('');
  return `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#f7f5f1;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#1c1917">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e7e3dd;border-radius:20px;padding:32px">
<p style="margin:0 0 24px;font-weight:600">knitpad</p>
<h1 style="margin:0 0 16px;font-size:22px">${escapeHtml(heading)}</h1>
${body}
<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#1c1917;color:#f7f5f1;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600">${escapeHtml(action.label)}</a></p>
<p style="margin:0;font-size:13px;color:#5f5852">If you didn’t ask for this, you can ignore this email.</p>
</div></body></html>`;
}

/** The emails the server sends. `url` values are built by the server from APP_URL. */
export const MAILS = {
  verifyEmail(to: string, url: string): Mail {
    const lines = [
      'Confirm this address to finish creating your knitpad account.',
      'The link works once and expires in 24 hours.',
    ];
    return {
      to,
      subject: 'Confirm your email for knitpad',
      text: `${lines.join('\n')}\n\n${url}\n\nIf you didn’t ask for this, you can ignore this email.\n`,
      html: layout('Confirm your email', lines, { label: 'Confirm email', url }),
    };
  },

  accountExists(to: string, signInUrl: string): Mail {
    const lines = [
      'Someone tried to create a knitpad account with this address, which already has one.',
      'If it was you, sign in instead, or reset your password from the sign-in page.',
    ];
    return {
      to,
      subject: 'You already have a knitpad account',
      text: `${lines.join('\n')}\n\n${signInUrl}\n`,
      html: layout('You already have an account', lines, { label: 'Sign in', url: signInUrl }),
    };
  },

  resetPassword(to: string, url: string): Mail {
    const lines = [
      'Use this link to choose a new password for your knitpad account.',
      'It works once and expires in 1 hour. Choosing a new password signs you out everywhere.',
    ];
    return {
      to,
      subject: 'Reset your knitpad password',
      text: `${lines.join('\n')}\n\n${url}\n\nIf you didn’t ask for this, you can ignore this email.\n`,
      html: layout('Reset your password', lines, { label: 'Choose a new password', url }),
    };
  },
};
