import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

describe('loadConfig', () => {
  it('applies safe defaults when nothing is set', () => {
    const config = loadConfig({});
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(1234);
    expect(config.logLevel).toBe('info');
    expect(config.jwtSecret).toBeUndefined();
    expect(config.allowedOrigins).toEqual(['http://localhost:5173', 'http://localhost:4173']);
  });

  it('coerces the port and splits origins', () => {
    const config = loadConfig({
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
});
