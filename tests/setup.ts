import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

const BLOCKED = 'outbound fetch blocked in offline tests';

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv('VITE_WORKER_URL', 'https://worker.test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      throw new Error(`${BLOCKED}: ${String(input)}`);
    }),
  );
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
