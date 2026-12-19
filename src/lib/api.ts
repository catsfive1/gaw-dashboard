import { clearTokens, getLeadToken, getModToken } from './auth';
import { isRecord } from './safe';

export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface ApiFetchOpts {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  lead?: boolean;
  signal?: AbortSignal;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

function baseUrl(): string {
  const raw = import.meta.env.VITE_WORKER_URL;
  const u = typeof raw === 'string' ? raw.trim() : '';
  if (!u) throw new ApiError('VITE_WORKER_URL not configured', 0);
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    throw new ApiError('VITE_WORKER_URL is not a valid URL', 0);
  }
  // Block javascript:/data: and other non-HTTP bases from becoming fetch targets.
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ApiError('VITE_WORKER_URL must be http(s)', 0);
  }
  return u.replace(/\/$/, '');
}

/** Reject absolute URLs, protocol-relative paths, and traversal in API paths. */
export function sanitizeApiPath(path: string): string {
  if (typeof path !== 'string' || path.length === 0) {
    throw new ApiError('invalid_path', 0);
  }
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new ApiError('invalid_path', 0);
  }
  if (path.includes('://') || path.includes('\\') || path.includes('..')) {
    throw new ApiError('invalid_path', 0);
  }
  return path;
}

function redirectToLogin(): void {
  if (typeof window === 'undefined') return;
  if (window.location.pathname === '/login') return;
  window.location.href = '/login';
}

export async function apiFetch<T>(path: string, opts: ApiFetchOpts = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const token = opts.lead ? getLeadToken() : getModToken();
  if (!token) throw new ApiError('no_token', 401);
  headers[opts.lead ? 'x-lead-token' : 'x-mod-token'] = token;

  const safePath = sanitizeApiPath(path);
  const res = await fetch(baseUrl() + safePath, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });

  if (res.status === 401) {
    clearTokens();
    redirectToLogin();
    throw new ApiError('unauthorized', 401);
  }

  let parsed: unknown;
  try {
    parsed = await res.json();
  } catch {
    throw new ApiError(`bad_response (${res.status})`, res.status);
  }

  // A JSON `null`, array, or primitive is not the {ok,data,error} envelope.
  if (!isRecord(parsed)) {
    throw new ApiError(`bad_response (${res.status})`, res.status);
  }

  const json = parsed as unknown as ApiEnvelope<T>;
  if (!json.ok) {
    const message = typeof json.error === 'string' && json.error ? json.error : 'api_error';
    throw new ApiError(message, res.status);
  }

  // Success payloads must be a non-null plain object. null / [] / primitives
  // used to flow through as "empty" dashboard data with no error or Retry.
  if (!('data' in parsed) || parsed.data === undefined || parsed.data === null) {
    throw new ApiError('missing_data', res.status);
  }
  if (!isRecord(parsed.data)) {
    throw new ApiError('invalid_payload', res.status);
  }

  return parsed.data as T;
}
