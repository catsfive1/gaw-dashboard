// Agent-support module registry client.
//
// Data sources, in priority order:
//   1. Local helper (tools/agent-modules-helper.py @ 127.0.0.1:8791) — reports
//      INSTALLED + LATEST versions and EXECUTES updates. This is the only source
//      that knows what's actually installed and can update from the page.
//   2. Public npm registry (CORS-enabled) — latest-only fallback for npm modules
//      when the helper is offline, so the tab still shows what's current.
//
// The helper echoes a per-run token via /health; we auto-adopt it so writes
// (/update) are gated without the operator ever copy-pasting a secret.

import manifest from '../data/agent-modules.json';
import { asArray, asBoolean, asNullableString, isRecord, safeHttpUrl } from './safe';

export interface AgentModule {
  id: string;
  name: string;
  description: string;
  kind: 'npm-global' | 'pip' | 'cargo';
  package: string;
  registry: 'npm' | 'pypi';
  updateCmd: string;
  docsUrl: string;
  homepage: string;
}

export interface ModuleState extends AgentModule {
  installed: string | null; // version string, or null if not installed / unknown
  latest: string | null;
  outdated: boolean;
  source: 'helper' | 'registry' | 'none';
}

function isAgentModule(value: unknown): value is AgentModule {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.description === 'string' &&
    (value.kind === 'npm-global' || value.kind === 'pip' || value.kind === 'cargo') &&
    typeof value.package === 'string' &&
    (value.registry === 'npm' || value.registry === 'pypi') &&
    typeof value.updateCmd === 'string' &&
    typeof value.docsUrl === 'string' &&
    typeof value.homepage === 'string'
  );
}

export const MODULES: AgentModule[] = asArray(
  isRecord(manifest) ? manifest.modules : [],
).filter(isAgentModule);

export const HELPER_BASE = 'http://127.0.0.1:8791';

let cachedToken: string | null = null;

/** Test-only: reset the in-memory helper token between cases. */
export function resetHelperTokenCache(): void {
  cachedToken = null;
}

interface HelperHealth {
  ok: boolean;
  name: string;
  version: string;
  token: string;
}

export interface HelperModuleRow {
  id: string;
  installed: string | null;
  latest: string | null;
  outdated: boolean;
}

const NPM_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/i;

export function npmLatestUrl(pkg: string): string | null {
  if (!NPM_NAME.test(pkg)) return null;
  if (pkg.startsWith('@')) {
    const slash = pkg.indexOf('/');
    if (slash <= 1) return null;
    const scope = pkg.slice(0, slash);
    const name = pkg.slice(slash + 1);
    if (!name) return null;
    return `https://registry.npmjs.org/${encodeURIComponent(scope)}/${encodeURIComponent(name)}/latest`;
  }
  return `https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`;
}

function parseHelperHealth(value: unknown): HelperHealth | null {
  if (!isRecord(value)) return null;
  const token = typeof value.token === 'string' ? value.token.trim() : '';
  if (!token) return null;
  return {
    ok: asBoolean(value.ok, true),
    name: typeof value.name === 'string' ? value.name : '',
    version: typeof value.version === 'string' ? value.version : '',
    token,
  };
}

function parseHelperRows(value: unknown): HelperModuleRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: HelperModuleRow[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) continue;
    rows.push({
      id: item.id,
      installed: asNullableString(item.installed),
      latest: asNullableString(item.latest),
      outdated: asBoolean(item.outdated),
    });
  }
  return rows;
}

export async function helperHealth(signal?: AbortSignal): Promise<HelperHealth | null> {
  try {
    const res = await fetch(`${HELPER_BASE}/health`, { signal });
    if (!res.ok) return null;
    const parsed: unknown = await res.json();
    const h = parseHelperHealth(parsed);
    if (h?.token) cachedToken = h.token;
    return h;
  } catch {
    return null;
  }
}

async function helperModulesOnce(signal?: AbortSignal): Promise<HelperModuleRow[] | 'unauthorized' | null> {
  try {
    const res = await fetch(`${HELPER_BASE}/modules`, {
      headers: { 'x-am-token': cachedToken ?? '' },
      signal,
    });
    if (res.status === 401) return 'unauthorized';
    if (!res.ok) return null;
    const parsed: unknown = await res.json();
    return parseHelperRows(parsed);
  } catch {
    return null;
  }
}

async function helperModules(signal?: AbortSignal): Promise<HelperModuleRow[] | null> {
  if (!cachedToken) {
    const h = await helperHealth(signal);
    if (!h) return null;
  }
  const first = await helperModulesOnce(signal);
  if (first !== 'unauthorized') return first;

  // Helper restarted and issued a new token; drop the stale cache and retry once.
  cachedToken = null;
  const h = await helperHealth(signal);
  if (!h) return null;
  const second = await helperModulesOnce(signal);
  return second === 'unauthorized' ? null : second;
}

// Compare two dotted version strings. Returns true if `latest` > `installed`.
export function isNewer(installed: string | null, latest: string | null): boolean {
  if (!installed || !latest) return false;
  const norm = (v: string) =>
    v.replace(/^v/, '').split(/[.+-]/).map((p) => parseInt(p, 10) || 0);
  const a = norm(installed);
  const b = norm(latest);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (y > x) return true;
    if (y < x) return false;
  }
  return false;
}

async function npmLatest(pkg: string, signal?: AbortSignal): Promise<string | null> {
  const url = npmLatestUrl(pkg);
  if (!url) return null;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const j: unknown = await res.json();
    if (!isRecord(j) || typeof j.version !== 'string' || !j.version) return null;
    return j.version;
  } catch {
    return null;
  }
}

// Build the full module state list. Uses the helper when available; otherwise
// falls back to the public npm registry for latest-only (pip modules show
// "helper offline" since PyPI's JSON API isn't CORS-readable from the browser).
export async function loadModuleStates(signal?: AbortSignal): Promise<{
  states: ModuleState[];
  helperOnline: boolean;
}> {
  const fromHelper = await helperModules(signal);
  const helperOnline = fromHelper != null;
  const byId = new Map<string, HelperModuleRow>();
  if (fromHelper) for (const r of fromHelper) byId.set(r.id, r);

  const states = await Promise.all(
    MODULES.map(async (m): Promise<ModuleState> => {
      const h = byId.get(m.id);
      if (h) {
        return {
          ...m,
          installed: h.installed,
          latest: h.latest,
          outdated: h.outdated,
          source: 'helper',
        };
      }
      // Helper offline / module not reported — try a CORS-safe latest lookup.
      const latest = m.registry === 'npm' ? await npmLatest(m.package, signal) : null;
      return {
        ...m,
        installed: null,
        latest,
        outdated: false,
        source: latest ? 'registry' : 'none',
      };
    }),
  );

  return { states, helperOnline };
}

export interface UpdateResult {
  ok: boolean;
  id: string;
  output: string;
  installed_after: string | null;
  error?: string;
}

function parseUpdateResult(value: unknown, id: string): UpdateResult {
  if (!isRecord(value)) {
    return { ok: false, id, output: '', installed_after: null, error: 'helper_bad_response' };
  }
  return {
    ok: asBoolean(value.ok),
    id: typeof value.id === 'string' ? value.id : id,
    output: typeof value.output === 'string' ? value.output : '',
    installed_after: asNullableString(value.installed_after),
    error: typeof value.error === 'string' ? value.error : undefined,
  };
}

// Trigger an actual update via the local helper. The helper runs ONLY the
// manifest's allowlisted updateCmd for this id.
export async function updateModule(id: string, signal?: AbortSignal): Promise<UpdateResult> {
  if (typeof id !== 'string' || !id.trim()) {
    return { ok: false, id, output: '', installed_after: null, error: 'invalid_id' };
  }
  try {
    if (!cachedToken) {
      const h = await helperHealth(signal);
      if (!h) {
        return { ok: false, id, output: '', installed_after: null, error: 'helper_offline' };
      }
    }
    const post = () =>
      fetch(`${HELPER_BASE}/update`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-am-token': cachedToken ?? '' },
        body: JSON.stringify({ id }),
        signal,
      });

    let res = await post();
    if (res.status === 401) {
      cachedToken = null;
      const h = await helperHealth(signal);
      if (!h) {
        return { ok: false, id, output: '', installed_after: null, error: 'helper_offline' };
      }
      res = await post();
    }
    if (!res.ok) {
      return {
        ok: false,
        id,
        output: '',
        installed_after: null,
        error: `helper_http_${res.status}`,
      };
    }
    let parsed: unknown;
    try {
      parsed = await res.json();
    } catch {
      return { ok: false, id, output: '', installed_after: null, error: 'helper_bad_response' };
    }
    return parseUpdateResult(parsed, id);
  } catch {
    return { ok: false, id, output: '', installed_after: null, error: 'helper_network' };
  }
}

export function moduleDocsHref(url: string): string | null {
  return safeHttpUrl(url);
}
