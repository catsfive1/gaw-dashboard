import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, sanitizeApiPath } from '../src/lib/api';
import { saveTokens } from '../src/lib/auth';
import { shouldRetryQuery } from '../src/lib/query';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('sanitizeApiPath', () => {
  it('accepts ordinary dashboard paths', () => {
    expect(sanitizeApiPath('/dashboard/summary')).toBe('/dashboard/summary');
    expect(sanitizeApiPath('/dashboard/features?limit=50')).toBe('/dashboard/features?limit=50');
  });

  it('rejects absolute, protocol-relative, and traversal paths', () => {
    expect(() => sanitizeApiPath('https://evil.test/x')).toThrow(ApiError);
    expect(() => sanitizeApiPath('//evil.test/x')).toThrow(ApiError);
    expect(() => sanitizeApiPath('/dashboard/../secret')).toThrow(ApiError);
    expect(() => sanitizeApiPath('dashboard/summary')).toThrow(ApiError);
    expect(() => sanitizeApiPath('')).toThrow(ApiError);
  });
});

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns envelope data on the happy path', async () => {
    saveTokens({ mod: 'tok' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ ok: true, data: { n: 1 } })),
    );
    await expect(apiFetch<{ n: number }>('/dashboard/summary')).resolves.toEqual({ n: 1 });
    expect(fetch).toHaveBeenCalledWith(
      'https://worker.test/dashboard/summary',
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-mod-token': 'tok' }),
      }),
    );
  });

  it('throws when the worker URL is missing or not http(s)', async () => {
    saveTokens({ mod: 'tok' });
    vi.stubEnv('VITE_WORKER_URL', '');
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({
      message: 'VITE_WORKER_URL not configured',
    });
    vi.stubEnv('VITE_WORKER_URL', 'javascript:alert(1)');
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({
      message: 'VITE_WORKER_URL must be http(s)',
    });
  });

  it('throws no_token without calling fetch', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({ message: 'no_token' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('clears tokens on 401 and does not treat HTML as JSON', async () => {
    saveTokens({ mod: 'tok', lead: 'lead' });
    const hrefSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        pathname: '/',
        set href(value: string) {
          hrefSpy(value);
        },
        get href() {
          return 'http://localhost/';
        },
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 401 })),
    );
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({ status: 401 });
    expect(localStorage.getItem('gaw_dash_mod_token')).toBeNull();
    expect(hrefSpy).toHaveBeenCalledWith('/login');
  });

  it('rejects malformed envelopes', async () => {
    saveTokens({ mod: 'tok' });
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(null)));
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({
      message: 'bad_response (200)',
    });

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(['not', 'an', 'envelope'])));
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({
      message: 'bad_response (200)',
    });

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({ message: 'missing_data' });

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true, data: null })));
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({ message: 'missing_data' });

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true, data: [] })));
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({ message: 'invalid_payload' });

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true, data: 'nope' })));
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({ message: 'invalid_payload' });

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true, data: 12 })));
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({ message: 'invalid_payload' });

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: false, error: 'nope' }, 500)));
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({ message: 'nope', status: 500 });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>', { status: 502 })),
    );
    await expect(apiFetch('/dashboard/summary')).rejects.toMatchObject({
      message: 'bad_response (502)',
    });
  });
});

describe('shouldRetryQuery', () => {
  it('does not retry auth or config failures', () => {
    expect(shouldRetryQuery(0, new ApiError('unauthorized', 401))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError('VITE_WORKER_URL not configured', 0))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError('api_error', 500))).toBe(true);
    expect(shouldRetryQuery(1, new ApiError('api_error', 500))).toBe(false);
  });
});
