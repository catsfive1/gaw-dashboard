import { describe, expect, it } from 'vitest';
import {
  asArray,
  asBoolean,
  asFiniteNumber,
  asNullableFiniteNumber,
  asNullableString,
  errorMessage,
  isAbortError,
  isRecord,
  safeHttpUrl,
} from '../src/lib/safe';

describe('safe helpers', () => {
  it('detects records vs arrays/null', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord('x')).toBe(false);
  });

  it('coerces numbers and strings defensively', () => {
    expect(asFiniteNumber('12', 0)).toBe(12);
    expect(asFiniteNumber('nope', 7)).toBe(7);
    expect(asFiniteNumber(Number.NaN, 3)).toBe(3);
    expect(asNullableFiniteNumber('')).toBeNull();
    expect(asNullableString(12)).toBe('12');
    expect(asNullableString({})).toBeNull();
    expect(asBoolean('yes', false)).toBe(false);
    expect(asArray(null)).toEqual([]);
  });

  it('allows only http(s) URLs', () => {
    expect(safeHttpUrl('https://example.com/docs')).toBe('https://example.com/docs');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,hi')).toBeNull();
    expect(safeHttpUrl('not a url')).toBeNull();
    expect(safeHttpUrl('')).toBeNull();
  });

  it('extracts error messages and abort errors', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage('nope')).toBe('nope');
    expect(errorMessage(null, 'fallback')).toBe('fallback');
    expect(isAbortError(new DOMException('Aborted', 'AbortError'))).toBe(true);
    expect(isAbortError(new Error('other'))).toBe(false);
  });
});
