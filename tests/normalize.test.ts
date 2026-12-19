import { describe, expect, it } from 'vitest';
import {
  featureDetailPath,
  normalizeFeatureDetail,
  normalizeFeaturesResponse,
  normalizeSummary,
} from '../src/lib/normalize';

describe('normalizeSummary', () => {
  it('passes through a well-formed payload', () => {
    const summary = normalizeSummary({
      health: { bindings: { D1: true, KV: false, R2: true, AI: false } },
      actions_24h: 4,
      actions_sparkline: [{ d: '2026-01-01', n: 2 }],
      firehose: {
        posts_24h: 9,
        comments_24h: 8,
        crawl_state: [{ community: 'gaw', last_cursor_ts: 1, last_run_at: 2 }],
      },
      modmail: { open_threads: 1, pending_enrichment: 0 },
      bot: { by_status: { polling: 3, commander_review: 1 }, open_polls: 2 },
      deathrow_armed: 5,
    });
    expect(summary.actions_24h).toBe(4);
    expect(summary.health.bindings.D1).toBe(true);
    expect(summary.bot.by_status.polling).toBe(3);
    expect(summary.firehose.crawl_state).toHaveLength(1);
  });

  it('fills defaults for null, arrays, and missing nested objects', () => {
    const summary = normalizeSummary(null);
    expect(summary.actions_24h).toBe(0);
    expect(summary.health.bindings).toEqual({ D1: false, KV: false, R2: false, AI: false });
    expect(summary.firehose.crawl_state).toEqual([]);
    expect(summary.bot.by_status).toEqual({});
    expect(normalizeSummary({ firehose: { crawl_state: 'nope' }, bot: { by_status: [] } }).bot.by_status).toEqual({});
  });

  it('drops non-object crawl rows and coerces numeric strings', () => {
    const summary = normalizeSummary({
      actions_24h: '11',
      firehose: { crawl_state: [null, { community: 1, last_run_at: '50' }] },
      bot: { by_status: { draft: '2', bad: 'x' } },
    });
    expect(summary.actions_24h).toBe(11);
    expect(summary.firehose.crawl_state).toEqual([
      { community: '', last_cursor_ts: null, last_run_at: 50 },
    ]);
    expect(summary.bot.by_status.draft).toBe(2);
    expect(summary.bot.by_status.bad).toBe(0);
  });
});

describe('normalizeFeaturesResponse', () => {
  it('keeps valid rows and drops rows without ids', () => {
    const res = normalizeFeaturesResponse({
      rows: [
        { id: 1, proposer_name: 'a', summary_refined: 'ok', status: 'draft' },
        { proposer_name: 'missing-id' },
        null,
      ],
      total: 1,
      limit: 50,
      offset: 0,
    });
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]?.id).toBe(1);
  });

  it('treats a non-array rows field as empty', () => {
    expect(normalizeFeaturesResponse({ rows: { id: 1 }, total: 'x' }).rows).toEqual([]);
    expect(normalizeFeaturesResponse(undefined).total).toBe(0);
  });
});

describe('normalizeFeatureDetail', () => {
  it('normalizes nested collections', () => {
    const detail = normalizeFeatureDetail({
      feature: { id: 9, status: 'polling', summary_refined: 's', tech_spec: 't' },
      polls: [{ id: 1, feature_id: 9, options_json: '["a"]' }, { nope: true }],
      votes: [{ id: 2, poll_id: 1, voter_id: 'u', option_index: 0 }],
      decisions: [{ id: 3, feature_id: 9, ts: 1, decision: 'approve' }],
      ai_audit: { total_cost_cents: '12', call_count: 2 },
    });
    expect(detail.feature.id).toBe(9);
    expect(detail.polls).toHaveLength(1);
    expect(detail.votes).toHaveLength(1);
    expect(detail.ai_audit.total_cost_cents).toBe(12);
  });

  it('throws on a missing feature object', () => {
    expect(() => normalizeFeatureDetail({ polls: [] })).toThrow('malformed_detail');
    expect(() => normalizeFeatureDetail(null)).toThrow('malformed_detail');
  });
});

describe('featureDetailPath', () => {
  it('encodes the id as a single path segment', () => {
    expect(featureDetailPath(12)).toBe('/dashboard/features/12');
    expect(featureDetailPath(1.5)).toBe('/dashboard/features/1.5');
  });

  it('rejects non-finite ids', () => {
    expect(() => featureDetailPath(Number.NaN)).toThrow('invalid_feature_id');
  });
});
