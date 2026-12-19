import { describe, expect, it, vi } from 'vitest';
import {
  isNewer,
  loadModuleStates,
  npmLatestUrl,
  resetHelperTokenCache,
  updateModule,
} from '../src/lib/agentModules';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('isNewer', () => {
  it('compares dotted versions', () => {
    expect(isNewer('1.0.0', '1.0.1')).toBe(true);
    expect(isNewer('1.2.0', '1.2.0')).toBe(false);
    expect(isNewer('2.0.0', '1.9.9')).toBe(false);
    expect(isNewer('v1.0.0', '1.0.1')).toBe(true);
  });

  it('returns false for missing versions', () => {
    expect(isNewer(null, '1.0.0')).toBe(false);
    expect(isNewer('1.0.0', null)).toBe(false);
  });
});

describe('npmLatestUrl', () => {
  it('encodes scoped and unscoped package names', () => {
    expect(npmLatestUrl('wrangler')).toBe('https://registry.npmjs.org/wrangler/latest');
    expect(npmLatestUrl('@llamaindex/liteparse')).toBe(
      'https://registry.npmjs.org/%40llamaindex/liteparse/latest',
    );
  });

  it('rejects names that could break out of the registry path', () => {
    expect(npmLatestUrl('../evil')).toBeNull();
    expect(npmLatestUrl('foo/bar')).toBeNull();
    expect(npmLatestUrl('pkg?x=1')).toBeNull();
    expect(npmLatestUrl('')).toBeNull();
  });
});

describe('loadModuleStates', () => {
  it('uses helper rows when the helper is online', async () => {
    resetHelperTokenCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/health')) {
          return jsonResponse({ ok: true, name: 'h', version: '1', token: 'abc' });
        }
        if (url.endsWith('/modules')) {
          return jsonResponse([
            { id: 'wrangler', installed: '1.0.0', latest: '1.1.0', outdated: true },
          ]);
        }
        throw new Error(`unexpected ${url}`);
      }),
    );
    const { helperOnline, states } = await loadModuleStates();
    expect(helperOnline).toBe(true);
    const wrangler = states.find((s) => s.id === 'wrangler');
    expect(wrangler?.installed).toBe('1.0.0');
    expect(wrangler?.source).toBe('helper');
  });

  it('falls back to npm when the helper is offline and never hits the real network', async () => {
    resetHelperTokenCache();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:8791')) {
        throw new Error('offline');
      }
      if (url.startsWith('https://registry.npmjs.org/')) {
        return jsonResponse({ version: '9.9.9' });
      }
      throw new Error(`unexpected ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { helperOnline, states } = await loadModuleStates();
    expect(helperOnline).toBe(false);
    const wrangler = states.find((s) => s.id === 'wrangler');
    expect(wrangler?.latest).toBe('9.9.9');
    expect(wrangler?.source).toBe('registry');
    expect(fetchMock.mock.calls.every(([u]) => String(u).includes('127.0.0.1') || String(u).includes('registry.npmjs.org'))).toBe(true);
  });

  it('treats a non-array helper payload as offline fallback', async () => {
    resetHelperTokenCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/health')) {
          return jsonResponse({ ok: true, token: 'abc' });
        }
        if (url.endsWith('/modules')) {
          return jsonResponse({ error: 'bad_token' });
        }
        if (url.startsWith('https://registry.npmjs.org/')) {
          return jsonResponse({ version: '1.2.3' });
        }
        throw new Error(`unexpected ${url}`);
      }),
    );
    const { helperOnline } = await loadModuleStates();
    expect(helperOnline).toBe(false);
  });

  it('refreshes a stale helper token after 401', async () => {
    resetHelperTokenCache();
    let healthCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/health')) {
          healthCalls += 1;
          return jsonResponse({ ok: true, token: healthCalls === 1 ? 'old' : 'new' });
        }
        if (url.endsWith('/modules')) {
          const headers = new Headers(init?.headers);
          if (headers.get('x-am-token') === 'old') {
            return jsonResponse({ error: 'bad_token' }, 401);
          }
          return jsonResponse([
            { id: 'wrangler', installed: '3.0.0', latest: '3.0.0', outdated: false },
          ]);
        }
        throw new Error(`unexpected ${url}`);
      }),
    );
    const { helperOnline, states } = await loadModuleStates();
    expect(helperOnline).toBe(true);
    expect(states.find((s) => s.id === 'wrangler')?.installed).toBe('3.0.0');
  });
});

describe('updateModule', () => {
  it('returns helper_offline instead of throwing', async () => {
    resetHelperTokenCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    await expect(updateModule('wrangler')).resolves.toMatchObject({
      ok: false,
      error: 'helper_offline',
    });
  });

  it('returns helper_bad_response for non-json bodies', async () => {
    resetHelperTokenCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/health')) return jsonResponse({ token: 'abc' });
        return new Response('not-json', { status: 200 });
      }),
    );
    await expect(updateModule('wrangler')).resolves.toMatchObject({
      ok: false,
      error: 'helper_bad_response',
    });
  });

  it('rejects blank ids', async () => {
    await expect(updateModule('  ')).resolves.toMatchObject({ error: 'invalid_id' });
  });
});
