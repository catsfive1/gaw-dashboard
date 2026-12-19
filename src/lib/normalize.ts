// Coerce untrusted /dashboard/* payloads into shapes the UI can render
// without throwing on missing fields, wrong types, or hostile JSON.

import {
  asArray,
  asBoolean,
  asFiniteNumber,
  asNullableFiniteNumber,
  asNullableString,
  asString,
  asStringRecord,
  isRecord,
} from './safe';

export interface CrawlStateRow {
  community: string;
  last_cursor_ts: number | null;
  last_run_at: number | null;
}

export interface SummaryResponse {
  health: { bindings: { D1: boolean; KV: boolean; R2: boolean; AI: boolean } };
  actions_24h: number;
  actions_sparkline: Array<{ d: string; n: number }>;
  firehose: {
    posts_24h: number;
    comments_24h: number;
    crawl_state: CrawlStateRow[];
  };
  modmail: {
    open_threads: number;
    pending_enrichment: number;
  };
  bot: {
    by_status: Record<string, number>;
    open_polls: number;
  };
  deathrow_armed: number;
}

export interface FeatureRow {
  id: number;
  proposer_name: string | null;
  summary_raw?: string | null;
  summary_refined: string | null;
  status: string;
  iteration_count: number | null;
  created_at: number | null;
}

export interface FeaturesResponse {
  rows: FeatureRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface PollRow {
  id: number;
  feature_id: number;
  options_json: string | null;
  status: string | null;
  expires_at: number | null;
}

export interface PollVoteRow {
  id: number;
  poll_id: number;
  voter_id: string;
  option_index: number;
}

export interface DecisionRow {
  id: number;
  feature_id: number;
  ts: number;
  decision: string;
  iteration: number | null;
  comments: string | null;
}

export interface FeatureDetail {
  feature: FeatureRow & {
    tech_spec?: string | null;
    acceptance?: string | null;
    commander_comments?: string | null;
    final_prompt?: string | null;
  };
  polls: PollRow[];
  votes: PollVoteRow[];
  decisions: DecisionRow[];
  ai_audit: { total_cost_cents: number; call_count: number };
}

function normalizeBindings(value: unknown): SummaryResponse['health']['bindings'] {
  const b = asStringRecord(value);
  return {
    D1: asBoolean(b.D1),
    KV: asBoolean(b.KV),
    R2: asBoolean(b.R2),
    AI: asBoolean(b.AI),
  };
}

function normalizeByStatus(value: unknown): Record<string, number> {
  const src = asStringRecord(value);
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(src)) {
    if (!key) continue;
    out[key] = asFiniteNumber(raw, 0);
  }
  return out;
}

export function normalizeSummary(value: unknown): SummaryResponse {
  const root = asStringRecord(value);
  const health = asStringRecord(root.health);
  const firehose = asStringRecord(root.firehose);
  const modmail = asStringRecord(root.modmail);
  const bot = asStringRecord(root.bot);

  const crawl_state: CrawlStateRow[] = asArray(firehose.crawl_state).flatMap((row) => {
    if (!isRecord(row)) return [];
    return [
      {
        community: asString(row.community, ''),
        last_cursor_ts: asNullableFiniteNumber(row.last_cursor_ts),
        last_run_at: asNullableFiniteNumber(row.last_run_at),
      },
    ];
  });

  const actions_sparkline = asArray(root.actions_sparkline).flatMap((row) => {
    if (!isRecord(row)) return [];
    return [{ d: asString(row.d, ''), n: asFiniteNumber(row.n, 0) }];
  });

  return {
    health: { bindings: normalizeBindings(health.bindings) },
    actions_24h: asFiniteNumber(root.actions_24h, 0),
    actions_sparkline,
    firehose: {
      posts_24h: asFiniteNumber(firehose.posts_24h, 0),
      comments_24h: asFiniteNumber(firehose.comments_24h, 0),
      crawl_state,
    },
    modmail: {
      open_threads: asFiniteNumber(modmail.open_threads, 0),
      pending_enrichment: asFiniteNumber(modmail.pending_enrichment, 0),
    },
    bot: {
      by_status: normalizeByStatus(bot.by_status),
      open_polls: asFiniteNumber(bot.open_polls, 0),
    },
    deathrow_armed: asFiniteNumber(root.deathrow_armed, 0),
  };
}

export function normalizeFeatureRow(value: unknown): FeatureRow | null {
  if (!isRecord(value)) return null;
  const id = asNullableFiniteNumber(value.id);
  if (id == null) return null;
  return {
    id,
    proposer_name: asNullableString(value.proposer_name),
    summary_raw: asNullableString(value.summary_raw),
    summary_refined: asNullableString(value.summary_refined),
    status: asString(value.status, 'unknown'),
    iteration_count: asNullableFiniteNumber(value.iteration_count),
    created_at: asNullableFiniteNumber(value.created_at),
  };
}

export function normalizeFeaturesResponse(value: unknown): FeaturesResponse {
  const root = asStringRecord(value);
  const rows = asArray(root.rows).flatMap((row) => {
    const normalized = normalizeFeatureRow(row);
    return normalized ? [normalized] : [];
  });
  return {
    rows,
    total: asFiniteNumber(root.total, rows.length),
    limit: asFiniteNumber(root.limit, rows.length),
    offset: asFiniteNumber(root.offset, 0),
  };
}

function normalizePoll(value: unknown): PollRow | null {
  if (!isRecord(value)) return null;
  const id = asNullableFiniteNumber(value.id);
  if (id == null) return null;
  return {
    id,
    feature_id: asFiniteNumber(value.feature_id, 0),
    options_json: asNullableString(value.options_json),
    status: asNullableString(value.status),
    expires_at: asNullableFiniteNumber(value.expires_at),
  };
}

function normalizeVote(value: unknown): PollVoteRow | null {
  if (!isRecord(value)) return null;
  const id = asNullableFiniteNumber(value.id);
  const poll_id = asNullableFiniteNumber(value.poll_id);
  if (id == null || poll_id == null) return null;
  return {
    id,
    poll_id,
    voter_id: asString(value.voter_id, ''),
    option_index: asFiniteNumber(value.option_index, -1),
  };
}

function normalizeDecision(value: unknown): DecisionRow | null {
  if (!isRecord(value)) return null;
  const id = asNullableFiniteNumber(value.id);
  if (id == null) return null;
  return {
    id,
    feature_id: asFiniteNumber(value.feature_id, 0),
    ts: asFiniteNumber(value.ts, 0),
    decision: asString(value.decision, ''),
    iteration: asNullableFiniteNumber(value.iteration),
    comments: asNullableString(value.comments),
  };
}

export function normalizeFeatureDetail(value: unknown): FeatureDetail {
  const root = asStringRecord(value);
  const featureRow = normalizeFeatureRow(root.feature);
  if (!featureRow || !isRecord(root.feature)) {
    throw new Error('malformed_detail');
  }
  const featureSrc = root.feature;
  const audit = asStringRecord(root.ai_audit);
  return {
    feature: {
      ...featureRow,
      tech_spec: asNullableString(featureSrc.tech_spec),
      acceptance: asNullableString(featureSrc.acceptance),
      commander_comments: asNullableString(featureSrc.commander_comments),
      final_prompt: asNullableString(featureSrc.final_prompt),
    },
    polls: asArray(root.polls).flatMap((row) => {
      const p = normalizePoll(row);
      return p ? [p] : [];
    }),
    votes: asArray(root.votes).flatMap((row) => {
      const v = normalizeVote(row);
      return v ? [v] : [];
    }),
    decisions: asArray(root.decisions).flatMap((row) => {
      const d = normalizeDecision(row);
      return d ? [d] : [];
    }),
    ai_audit: {
      total_cost_cents: asFiniteNumber(audit.total_cost_cents, 0),
      call_count: asFiniteNumber(audit.call_count, 0),
    },
  };
}

/** Encode a feature id for use as a single URL path segment. */
export function featureDetailPath(id: number): string {
  if (!Number.isFinite(id)) {
    throw new Error('invalid_feature_id');
  }
  return `/dashboard/features/${encodeURIComponent(String(id))}`;
}
