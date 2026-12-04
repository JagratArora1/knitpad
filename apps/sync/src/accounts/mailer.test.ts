import { describe, expect, it } from 'vitest';
import { createOutbox, createResendMailer, MAILS, MailError } from './mailer.ts';

describe('mailer', () => {
  it("sends through Resend's API with the key and sender", async () => {
    const requests: { url: string; init: RequestInit | undefined }[] = [];
    const mailer = createResendMailer({
      apiKey: 're_test_key',
      from: 'knitpad <no-reply@mail.example.test>',
      fetchImpl: ((url: string, init?: RequestInit) => {
        requests.push({ url, init });
        return Promise.resolve(new Response('{"id":"1"}', { status: 200 }));
      }) as typeof fetch,
    });
    await mailer.send(
      MAILS.verifyEmail('ada@example.test', 'https://app.test/verify-email?token=t'),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.resend.com/emails');
    expect(new Headers(requests[0]?.init?.headers).get('authorization')).toBe('Bearer re_test_key');
    const body = requests[0]?.init?.body;
    expect(JSON.parse(typeof body === 'string' ? body : '{}')).toMatchObject({
      from: 'knitpad <no-reply@mail.example.test>',
      to: ['ada@example.test'],
      subject: 'Confirm your email for knitpad',
    });
  });

  it('fails when Resend refuses, without the response body in the error', async () => {
    const mailer = createResendMailer({
      apiKey: 'k',
      from: 'f',
      fetchImpl: () =>
        Promise.resolve(new Response('{"message":"ada@example.test bad"}', { status: 422 })),
    });
    const sent = mailer.send(MAILS.resetPassword('ada@example.test', 'https://app.test/x'));
    await expect(sent).rejects.toThrow(MailError);
    await expect(sent).rejects.toThrow('Resend refused the message (422)');
  });

  it('keeps the last 50 messages in the outbox', async () => {
    const outbox = createOutbox(() => 7);
    for (let i = 0; i < 55; i += 1) {
      await outbox.send({ to: `u${String(i)}@example.test`, subject: 's', text: 't', html: 'h' });
    }
    const messages = outbox.messages();
    expect(messages).toHaveLength(50);
    expect(messages[0]).toMatchObject({ to: 'u5@example.test', sentAt: 7 });
  });

  it('escapes the link in the HTML body', () => {
    const mail = MAILS.verifyEmail('a@example.test', 'https://app.test/v?token=a&x="><b>');
    expect(mail.html).toContain('https://app.test/v?token=a&amp;x=&quot;&gt;&lt;b&gt;');
    expect(mail.html).not.toContain('"><b>');
    expect(mail.text).toContain('https://app.test/v?token=a&x="><b>');
  });
});
