import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, ApiError, ServerDownError } from './api';

describe('api error handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('surfaces a non-JSON error response as an ApiError with a readable message, not a SyntaxError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html><body>502 Bad Gateway</body></html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    );

    await expect(api.get('/api/whatever')).rejects.toBeInstanceOf(ApiError);
    await expect(api.get('/api/whatever')).rejects.not.toBeInstanceOf(SyntaxError);
  });

  it('gives the ApiError a readable, non-empty message when the body is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html><body>502 Bad Gateway</body></html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    );

    try {
      await api.get('/api/whatever');
      expect.unreachable('expected api.get to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).message.length).toBeGreaterThan(0);
      expect((err as ApiError).status).toBe(502);
    }
  });

  it('still parses valid JSON error bodies as before', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Not found', code: 'NOT_FOUND' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(api.get('/api/whatever')).rejects.toMatchObject({
      message: 'Not found',
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('still throws ServerDownError when fetch itself fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api.get('/api/whatever')).rejects.toBeInstanceOf(ServerDownError);
  });
});
