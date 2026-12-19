// Coerce untrusted /dashboard/* payloads into shapes the UI can render
// without throwing on missing fields, wrong types, or hostile JSON.

import {
  asArray,
  asFiniteNumber,
  asNullableBoolean,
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
  health: { bindings: { D1: boolean | null; KV: boolean | null; R2: boolean | null; AI: boolean | null } };
  actions_24h: number | null;
  actions_sparkline: Array<{ d: string; n: number }>;
  firehose: {
    posts_24h: number | null;
    comments_24h: number | null;
    crawl_state: CrawlStateRow[];
    crawl_state_known: boolean;
  };
  modmail: {
    open_threads: number | null;
    pending_enrichment: number | null;
  };
  bot: {
    by_status: Record<string, number>;
    by_status_known: boolean;
    open_polls: number | null;
  };
  deathrow_armed: number | null;
  partial: boolean;
  missing: string[];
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

function requirePlainObject(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(label);
  }
  return value;
}

function normalizeBindings(value: unknown): {
  bindings: SummaryResponse['health']['bindings'];
  missing: boolean;
} {
  if (!isRecord(value)) {
    return {
      bindings: { D1: null, KV: null, R2: null, AI: null },
      missing: true,
    };
  }
  const bindings = {
    D1: asNullableBoolean(value.D1),
    KV: asNullableBoolean(value.KV),
    R2: asNullableBoolean(value.R2),
    AI: asNullableBoolean(value.AI),
  };
  const missing = Object.values(bindings).some((v) => v == null);
  return { bindings, missing };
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
  const root = requirePlainObject(value, 'invalid_payload');
  const missing: string[] = [];

  const health = isRecord(root.health) ? root.health : null;
  if (!health) missing.push('health');
  const bindingState = normalizeBindings(health?.bindings);
  if (bindingState.missing) missing.push('health.bindings');

  const firehose = isRecord(root.firehose) ? root.firehose : null;
  if (!firehose) missing.push('firehose');
  const crawlKnown = !!firehose && Array.isArray(firehose.crawl_state);
  if (firehose && !crawlKnown) missing.push('firehose.crawl_state');

  const crawl_state: CrawlStateRow[] = crawlKnown
    ? asArray(firehose?.crawl_state).flatMap((row) => {
        if (!isRecord(row)) return [];
        return [
          {
            community: asString(row.community, ''),
            last_cursor_ts: asNullableFiniteNumber(row.last_cursor_ts),
            last_run_at: asNullableFiniteNumber(row.last_run_at),
          },
        ];
      })
    : [];

  const modmail = isRecord(root.modmail) ? root.modmail : null;
  if (!modmail) missing.push('modmail');

  const bot = isRecord(root.bot) ? root.bot : null;
  if (!bot) missing.push('bot');
  const byStatusKnown = !!bot && isRecord(bot.by_status);
  if (bot && !byStatusKnown) missing.push('bot.by_status');

  const actions_24h = asNullableFiniteNumber(root.actions_24h);
  if (actions_24h == null) missing.push('actions_24h');
  const deathrow_armed = asNullableFiniteNumber(root.deathrow_armed);
  if (deathrow_armed == null) missing.push('deathrow_armed');

  const posts_24h = firehose ? asNullableFiniteNumber(firehose.posts_24h) : null;
  const comments_24h = firehose ? asNullableFiniteNumber(firehose.comments_24h) : null;
  if (firehose && posts_24h == null) missing.push('firehose.posts_24h');
  if (firehose && comments_24h == null) missing.push('firehose.comments_24h');

  const open_threads = modmail ? asNullableFiniteNumber(modmail.open_threads) : null;
  const pending_enrichment = modmail ? asNullableFiniteNumber(modmail.pending_enrichment) : null;
  if (modmail && open_threads == null) missing.push('modmail.open_threads');
  if (modmail && pending_enrichment == null) missing.push('modmail.pending_enrichment');

  const open_polls = bot ? asNullableFiniteNumber(bot.open_polls) : null;
  if (bot && open_polls == null) missing.push('bot.open_polls');

  const actions_sparkline = asArray(root.actions_sparkline).flatMap((row) => {
    if (!isRecord(row)) return [];
    return [{ d: asString(row.d, ''), n: asFiniteNumber(row.n, 0) }];
  });

  return {
    health: { bindings: bindingState.bindings },
    actions_24h,
    actions_sparkline,
    firehose: {
      posts_24h,
      comments_24h,
      crawl_state,
      crawl_state_known: crawlKnown,
    },
    modmail: {
      open_threads,
      pending_enrichment,
    },
    bot: {
      by_status: byStatusKnown ? normalizeByStatus(bot?.by_status) : {},
      by_status_known: byStatusKnown,
      open_polls,
    },
    deathrow_armed,
    partial: missing.length > 0,
    missing,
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
  const root = requirePlainObject(value, 'invalid_payload');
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
  const root = requirePlainObject(value, 'malformed_detail');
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
