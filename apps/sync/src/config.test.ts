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
});
