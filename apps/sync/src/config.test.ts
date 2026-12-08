import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';
import { TEST_JWT_SECRET } from './test/secrets.ts';

const SECRET = { JWT_SECRET: TEST_JWT_SECRET };

describe('loadConfig', () => {
  it('requires JWT_SECRET: no anonymous sync, ever', () => {
    expect(() => loadConfig({})).toThrow(/JWT_SECRET is required/);
  });

  it('applies safe defaults for everything else', () => {
    const config = loadConfig({ ...SECRET });
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(1234);
    expect(config.logLevel).toBe('info');
    expect(config.jwtSecret).toBe(TEST_JWT_SECRET);
    expect(config.allowedOrigins).toEqual(['http://localhost:5173', 'http://localhost:4173']);
    expect(config.messageRate).toEqual({ perSecond: 100, burst: 300 });
  });

  it('reads the message rate limit and refuses a zero rate', () => {
    const config = loadConfig({
      ...SECRET,
      SYNC_MESSAGES_PER_SECOND: '20',
      SYNC_MESSAGE_BURST: '40',
    });
    expect(config.messageRate).toEqual({ perSecond: 20, burst: 40 });
    expect(() => loadConfig({ ...SECRET, SYNC_MESSAGES_PER_SECOND: '0' })).toThrow(
      /SYNC_MESSAGES_PER_SECOND/,
    );
  });

  it('coerces the port and splits origins', () => {
    const config = loadConfig({
      ...SECRET,
      SYNC_PORT: '8080',
      ALLOWED_ORIGINS: ' https://knitpad.example , ,http://localhost:5173',
    });
    expect(config.port).toBe(8080);
    expect(config.allowedOrigins).toEqual(['https://knitpad.example', 'http://localhost:5173']);
  });

  it('rejects an out-of-range port and a short JWT secret, naming both', () => {
    const load = () => loadConfig({ SYNC_PORT: '70000', JWT_SECRET: 'short' });
    expect(load).toThrow(ConfigError);
    expect(load).toThrow(/SYNC_PORT.*JWT_SECRET/);
  });

  it('stores documents in SQLite unless Postgres is chosen explicitly', () => {
    const config = loadConfig({
      ...SECRET,
      SQLITE_PATH: './data/dev.sqlite',
      DATABASE_URL: 'postgresql://user:pw@db.example/knitpad?sslmode=require',
    });
    // A DATABASE_URL in a developer's .env is not enough to use it (D30).
    expect(config.storage).toEqual({ kind: 'sqlite', path: './data/dev.sqlite' });
  });

  it('uses Postgres when SYNC_STORAGE=postgres, and then requires DATABASE_URL', () => {
    const url = 'postgresql://user:pw@db.example/knitpad?sslmode=require';
    expect(loadConfig({ ...SECRET, SYNC_STORAGE: 'postgres', DATABASE_URL: url }).storage).toEqual({
      kind: 'postgres',
      url,
    });
    expect(() => loadConfig({ ...SECRET, SYNC_STORAGE: 'postgres' })).toThrow(
      /DATABASE_URL is required/,
    );
  });

  it('rejects a DATABASE_URL that is not a Postgres URL, without echoing it', () => {
    const load = () =>
      loadConfig({
        ...SECRET,
        SYNC_STORAGE: 'postgres',
        DATABASE_URL: 'mysql://user:secret@db.example/x',
      });
    expect(load).toThrow(/DATABASE_URL/);
    expect(load).not.toThrow(/secret/);
  });

  it('defaults accounts to local URLs, the dev outbox and no Google (M4)', () => {
    const config = loadConfig({ ...SECRET, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: ' ' });
    expect(config.publicUrl).toBe('http://localhost:1234');
    expect(config.appUrl).toBe('http://localhost:5173');
    expect(config.mail).toEqual({ transport: 'outbox' });
    // Empty values, as in a copied .env.example, count as unset.
    expect(config.google).toBeNull();
    expect(config.trustProxy).toBe(false);
  });

  it('takes Google only as a pair, and Resend only with a key and sender', () => {
    expect(() => loadConfig({ ...SECRET, GOOGLE_CLIENT_ID: 'id' })).toThrow(/both be set/);
    expect(
      loadConfig({ ...SECRET, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' }).google,
    ).toEqual({ clientId: 'id', clientSecret: 'secret' });
    expect(() => loadConfig({ ...SECRET, MAIL_TRANSPORT: 'resend' })).toThrow(/RESEND_API_KEY/);
    expect(
      loadConfig({
        ...SECRET,
        MAIL_TRANSPORT: 'resend',
        RESEND_API_KEY: 're_x',
        MAIL_FROM: 'knitpad <no-reply@mail.example.test>',
      }).mail,
    ).toEqual({
      transport: 'resend',
      apiKey: 're_x',
      from: 'knitpad <no-reply@mail.example.test>',
    });
  });

  it('keeps origins only, without paths or trailing slashes', () => {
    const config = loadConfig({
      ...SECRET,
      SYNC_PUBLIC_URL: 'https://sync.example.test/',
      APP_URL: 'https://app.example.test/some/path',
    });
    expect(config.publicUrl).toBe('https://sync.example.test');
    expect(config.appUrl).toBe('https://app.example.test');
  });

  it('refuses the outbox and plain http in production', () => {
    const production = {
      ...SECRET,
      NODE_ENV: 'production',
      MAIL_TRANSPORT: 'resend',
      RESEND_API_KEY: 're_x',
      MAIL_FROM: 'f',
      SYNC_PUBLIC_URL: 'https://sync.example.test',
      APP_URL: 'https://app.example.test',
    };
    expect(loadConfig(production).mail.transport).toBe('resend');
    expect(() => loadConfig({ ...production, MAIL_TRANSPORT: 'outbox' })).toThrow(/outbox/);
    expect(() => loadConfig({ ...production, APP_URL: 'http://app.example.test' })).toThrow(
      /APP_URL must be https/,
    );
    expect(() =>
      loadConfig({ ...production, SYNC_PUBLIC_URL: 'http://sync.example.test' }),
    ).toThrow(/SYNC_PUBLIC_URL must be https/);
  });
});
