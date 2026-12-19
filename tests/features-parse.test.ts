import { describe, expect, it } from 'vitest';
import { parseOptions } from '../src/pages/Features';

describe('parseOptions', () => {
  it('parses a JSON string array', () => {
    expect(parseOptions('["yes","no"]')).toEqual(['yes', 'no']);
  });

  it('stringifies non-string entries', () => {
    expect(parseOptions('[1,{"a":1}]')).toEqual(['1', '{"a":1}']);
  });

  it('returns empty for hostile or malformed JSON', () => {
    expect(parseOptions(null)).toEqual([]);
    expect(parseOptions('')).toEqual([]);
    expect(parseOptions('{')).toEqual([]);
    expect(parseOptions('{"a":1}')).toEqual([]);
    expect(parseOptions('"just a string"')).toEqual([]);
  });
});
