/** Thrown for any non-2xx response; `code` matches the server's error codes. */
export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR') {
    super(message);
  }
}

/** Thrown when the local server is not answering at all. */
export class ServerDownError extends Error {}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ServerDownError('Service not reachable');
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // Non-JSON body (e.g. an HTML error page from a misconfigured proxy) — surface a
      // typed, readable error instead of letting a raw SyntaxError escape.
      const message = res.ok ? 'Unexpected response from server' : `Request failed (${res.status})`;
      throw new ApiError(res.status, message, 'INVALID_RESPONSE');
    }
  }
  if (!res.ok) {
    const errData = data as { error?: string; code?: string } | null;
    throw new ApiError(res.status, errData?.error ?? 'Request failed', errData?.code);
  }
  return data as T;
}

export const api = {
  get: <T,>(path: string) => call<T>('GET', path),
  post: <T,>(path: string, body?: unknown) => call<T>('POST', path, body),
  patch: <T,>(path: string, body?: unknown) => call<T>('PATCH', path, body),
  put: <T,>(path: string, body?: unknown) => call<T>('PUT', path, body),
};
