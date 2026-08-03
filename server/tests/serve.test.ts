import { describe, it, expect, afterEach } from 'vitest';
import { resolveHost, resolvePort } from '../src/serve.js';

const ORIGINAL_HOST = process.env.HOST;
const ORIGINAL_PORT = process.env.PORT;

afterEach(() => {
  if (ORIGINAL_HOST === undefined) delete process.env.HOST;
  else process.env.HOST = ORIGINAL_HOST;
  if (ORIGINAL_PORT === undefined) delete process.env.PORT;
  else process.env.PORT = ORIGINAL_PORT;
});

describe('resolveHost', () => {
  it('defaults to loopback only -- the server must never be reachable from the shop wifi by default', () => {
    delete process.env.HOST;
    expect(resolveHost()).toBe('127.0.0.1');
  });

  it('honours an explicit HOST override, so it can be opened up deliberately later', () => {
    process.env.HOST = '0.0.0.0';
    expect(resolveHost()).toBe('0.0.0.0');
  });
});

describe('resolvePort', () => {
  it('defaults to 4600', () => {
    delete process.env.PORT;
    expect(resolvePort()).toBe(4600);
  });

  it('honours an explicit PORT override', () => {
    process.env.PORT = '5000';
    expect(resolvePort()).toBe(5000);
  });
});
