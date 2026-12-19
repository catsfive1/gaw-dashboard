import { ApiError } from './api';

/** Do not retry auth failures or missing-config errors; they will not succeed. */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403 || error.status === 0) return false;
  }
  return failureCount < 1;
}
