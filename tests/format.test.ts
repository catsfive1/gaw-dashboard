import { describe, expect, it, vi } from 'vitest';
import { formatCents, timeAgo, timeAgoAny, truncate } from '../src/lib/format';

describe('timeAgo', () => {
  it('formats recent timestamps', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    expect(timeAgo(1_700_000_000_000 - 5_000)).toBe('5s ago');
    expect(timeAgo(1_700_000_000_000 - 120_000)).toBe('2m ago');
    expect(timeAgo(1_700_000_000_000 - 3 * 3_600_000)).toBe('3h ago');
  });

  it('handles null, NaN, and future values', () => {
    expect(timeAgo(null)).toBe('-');
    expect(timeAgo(undefined)).toBe('-');
    expect(timeAgo(Number.NaN)).toBe('-');
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    expect(timeAgo(5000)).toBe('in the future');
  });
});

describe('timeAgoAny', () => {
  it('treats values below 1e12 as seconds', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    expect(timeAgoAny(1_700_000_000 - 10)).toBe('10s ago');
  });

  it('rejects non-finite input', () => {
    expect(timeAgoAny(Number.POSITIVE_INFINITY)).toBe('-');
  });
});

describe('truncate', () => {
  it('returns the original string when short enough', () => {
    expect(truncate('hello', 10)).toBe('hello');
  });

  it('ellipsizes long strings', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
  });

  it('handles hostile length and non-string input', () => {
    expect(truncate('abcdef', 0)).toBe('');
    expect(truncate('abcdef', -3)).toBe('');
    expect(truncate('abcdef', 1)).toBe('…');
    expect(truncate(null, 5)).toBe('');
    expect(truncate(undefined, 5)).toBe('');
    expect(truncate('abcdef', Number.NaN)).toBe('');
  });
});

describe('formatCents', () => {
  it('formats cents as dollars', () => {
    expect(formatCents(1234)).toBe('$12.34');
    expect(formatCents(0)).toBe('$0.00');
  });

  it('treats null, NaN, and non-numeric values as zero', () => {
    expect(formatCents(null)).toBe('$0.00');
    expect(formatCents(undefined)).toBe('$0.00');
    expect(formatCents(Number.NaN)).toBe('$0.00');
  });
});
