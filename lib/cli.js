import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createHash } from 'node:crypto';

const API_URL = 'https://searchapi.api.cloud.yandex.net/v2/wordstat/topRequests';
const API_VERSION = 'yandex-search-api-v2-wordstat-topRequests';
const DEFAULT_REGIONS = ['225'];
const DEFAULT_NUM_PHRASES = 200;
const DEFAULT_SECRET_PATH = path.join(os.homedir(), '.config', 'codex-tools', 'yandex-search-api-key');

export async function runCli(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    printHelp();
    return;
  }

  const outDir = path.resolve(args.outDir || path.join(process.cwd(), 'docs', 'analysis', 'wordstat'));
  const stateFile = path.resolve(args.stateFile || path.join(outDir, 'wordstat-state-v2.json'));
  await fs.mkdir(outDir, { recursive: true });

  normalizeAliases(args);

  if (args.exportIncompletePhrases) {
    const state = await loadState(stateFile);
    const phrases = exportIncompletePhrases(state);
    console.log(phrases.join('\n'));
    return;
  }

  if (args.summaryOnly || args.dryRun) {
    const state = await loadState(stateFile);
    console.log(JSON.stringify(buildSummary(state, { outDir, stateFile }), null, 2));
    return;
  }

  const state = normalizeState(await loadState(stateFile));
  let phrases = await resolvePhrases(args);
  if (!phrases.length && args.retryIncomplete) phrases = state.request.phrases || [];
  if (!phrases.length) throw new Error('No phrases. Use --phrases/--phrases-file, or --retry-incomplete with an existing state file.');

  const regions = splitList(args.regions || (args.retryIncomplete && state.request.regions?.length ? state.request.regions.join(',') : DEFAULT_REGIONS.join(',')));
  const numPhrases = Number(args.numPhrases || DEFAULT_NUM_PHRASES);
  const maxRequests = args.maxRequests ? Number(args.maxRequests) : Number.POSITIVE_INFINITY;
  const maxRetries = Number(args.maxRetries ?? process.env.WORDSTAT_MAX_RETRIES ?? 2);
  const maxNullAttempts = Number(args.maxNullAttempts ?? 3);
  const retryBaseMs = Number(args.retryBaseMs ?? process.env.WORDSTAT_RETRY_BASE_MS ?? 1200);
  const retryMaxMs = Number(args.retryMaxMs ?? process.env.WORDSTAT_RETRY_MAX_MS ?? 15000);
  const cacheTtlHours = args.cacheTtlHours == null ? null : Number(args.cacheTtlHours);
  const startedAt = new Date().toISOString();
  mergeRequest(state, { phrases, regions, numPhrases });
  state.inputFingerprint = inputFingerprint({ phrases, regions, numPhrases });

  const key = args.mockFile ? null : await getApiKey(args);
  const mockResponses = args.mockFile ? await loadMockResponses(args.mockFile) : null;
  let usedRequests = 0;
  const run = {
    startedAt,
    finishedAt: null,
    requestedPairs: phrases.length * regions.length,
    attemptedPairs: 0,
    succeededPairs: 0,
    incompletePairs: 0,
    failedPairs: 0,
    retries: 0,
    maxRequests
  };

  for (const phrase of phrases) {
    for (const region of regions) {
      const request = { phrase, region: String(region), numPhrases };
      const keyName = pairKey(request);
      if (!shouldFetch(state, keyName, { retryIncomplete: args.retryIncomplete, forceRetryNull: args.forceRetryNull, refreshStale: args.refreshStale, cacheTtlHours })) {
        continue;
      }
      if (usedRequests >= maxRequests) break;
      usedRequests += 1;
      run.attemptedPairs += 1;
      state.quota.attempted += 1;
      try {
        const response = mockResponses
          ? lookupMockResponse(mockResponses, request)
          : await requestWithRetry({ apiKey: key, request, maxRetries, retryBaseMs, retryMaxMs, onRetry: () => {
              run.retries += 1;
              state.quota.retried += 1;
            } });
        saveResponse(state, request, response, { maxNullAttempts });
        if (isCompleteResponse(response)) {
          run.succeededPairs += 1;
          state.quota.succeeded += 1;
        } else {
          run.incompletePairs += 1;
        }
      } catch (error) {
        const failure = buildFailure(error);
        state.failed[keyName] = { ...request, failedAt: new Date().toISOString(), error: failure };
        delete state.completed[keyName];
        delete state.incomplete[keyName];
        run.failedPairs += 1;
        if (failure.status === 429) {
          state.quota.quotaBlocked += 1;
          state.quota.cooldownUntil = new Date(Date.now() + retryMaxMs).toISOString();
        }
      }
      await writeStateAndReports({ state, outDir, stateFile });
    }
    if (usedRequests >= maxRequests) break;
  }

  run.finishedAt = new Date().toISOString();
  state.runs.unshift(run);
  state.runs = state.runs.slice(0, 30);
  await writeStateAndReports({ state, outDir, stateFile });
  console.log(JSON.stringify(buildSummary(state, { outDir, stateFile }), null, 2));
}

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      out.help = true;
      continue;
    }
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      out[key] = next;
      i += 1;
    } else {
      out[key] = true;
    }
  }
  return out;
}

function normalizeAliases(args) {
  if (args.forceRetryNull) args.retryIncomplete = true;
  if (args.maxAttempts != null && args.maxRetries == null) args.maxRetries = args.maxAttempts;
  if (args.retryBackoffBaseMs != null && args.retryBaseMs == null) args.retryBaseMs = args.retryBackoffBaseMs;
  if (args.retryBackoffMaxMs != null && args.retryMaxMs == null) args.retryMaxMs = args.retryBackoffMaxMs;
  if (args.json === false) args.json = true;
}

async function resolvePhrases(args) {
  const phrases = [];
  if (args.phrases) phrases.push(...String(args.phrases).split(','));
  if (args.phrasesFile) phrases.push(...(await fs.readFile(path.resolve(args.phrasesFile), 'utf8')).split(/\r?\n/));
  return [...new Set(phrases.map((x) => x.trim()).filter(Boolean).filter((x) => !x.startsWith('#')))];
}

function splitList(value) {
  return String(value).split(',').map((x) => x.trim()).filter(Boolean);
}

async function getApiKey(args) {
  if (args.apiKey) return String(args.apiKey);
  if (process.env.WORDSTAT_API_KEY) return process.env.WORDSTAT_API_KEY;
  if (process.env.YANDEX_SEARCH_API_KEY) return process.env.YANDEX_SEARCH_API_KEY;
  try {
    const key = (await fs.readFile(DEFAULT_SECRET_PATH, 'utf8')).trim();
    if (key) return key;
  } catch {
    // no-op
  }
  throw new Error(`No API key. Set WORDSTAT_API_KEY/YANDEX_SEARCH_API_KEY or create ${DEFAULT_SECRET_PATH}`);
}

async function requestWithRetry({ apiKey, request, maxRetries, retryBaseMs, retryMaxMs, onRetry }) {
  let attempt = 0;
  while (true) {
    try {
      return await requestTop({ apiKey, ...request });
    } catch (error) {
      const retryable = error.status === 429 || error.status >= 500 || error.code === 'UND_ERR_CONNECT_TIMEOUT';
      if (!retryable || attempt >= maxRetries) throw error;
      attempt += 1;
      onRetry?.(error, attempt);
      const delay = Math.min(retryMaxMs, retryBaseMs * 2 ** (attempt - 1)) + Math.floor(Math.random() * 250);
      await sleep(delay);
    }
  }
}

async function requestTop({ apiKey, phrase, region, numPhrases }) {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Api-Key ${apiKey}`,
      'Content-Type': 'application/json;charset=utf-8'
    },
    body: JSON.stringify({ phrase, regions: [String(region)], num_phrases: Number(numPhrases) })
  });
  if (!response.ok) {
    const text = await response.text();
    const error = new Error(`Wordstat API ${response.status} for "${phrase}" region ${region}: ${text}`);
    error.status = response.status;
    error.body = text;
    throw error;
  }
  return response.json();
}

async function loadMockResponses(file) {
  return JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
}

function lookupMockResponse(mock, request) {
  const exact = mock[pairKey(request)] ?? mock[`${request.phrase}|${request.region}`];
  if (!exact) {
    const error = new Error(`No mock response for ${request.phrase} [${request.region}]`);
    error.status = 404;
    throw error;
  }
  if (exact.error) {
    const error = new Error(exact.error.message || 'Mock error');
    error.status = exact.error.status || 500;
    error.body = JSON.stringify(exact.error);
    throw error;
  }
  return exact.response ?? exact;
}

async function loadState(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return emptyState();
  }
}

function normalizeState(state) {
  const normalized = { ...emptyState(), ...state };
  normalized.request = { ...emptyState().request, ...(state.request || {}) };
  normalized.completed = state.completed || {};
  normalized.incomplete = state.incomplete || {};
  normalized.failed = state.failed || {};
  normalized.quota = { ...emptyState().quota, ...(state.quota || {}) };
  normalized.runs = Array.isArray(state.runs) ? state.runs : [];
  return normalized;
}

function emptyState() {
  return {
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    apiVersion: API_VERSION,
    inputFingerprint: null,
    request: { phrases: [], regions: [], numPhrases: DEFAULT_NUM_PHRASES },
    completed: {},
    incomplete: {},
    failed: {},
    quota: { attempted: 0, succeeded: 0, retried: 0, quotaBlocked: 0, cooldownUntil: null },
    runs: []
  };
}

function mergeRequest(state, request) {
  state.schemaVersion = 2;
  state.apiVersion = API_VERSION;
  state.request = {
    phrases: [...new Set([...(state.request.phrases || []), ...request.phrases])],
    regions: [...new Set([...(state.request.regions || []), ...request.regions.map(String)])],
    numPhrases: request.numPhrases
  };
}

function shouldFetch(state, keyName, { retryIncomplete, forceRetryNull, refreshStale, cacheTtlHours }) {
  const completed = state.completed[keyName];
  if (completed && !refreshStale && !isStale(completed.collectedAt, cacheTtlHours)) return false;
  if (completed && !refreshStale) return false;
  const incomplete = state.incomplete[keyName];
  if (incomplete?.status === 'exhausted_null_total_count' && !forceRetryNull) return false;
  if ((incomplete || state.failed[keyName]) && !retryIncomplete) return false;
  return true;
}

function isStale(collectedAt, ttlHours) {
  if (ttlHours == null || !collectedAt) return false;
  return Date.now() - new Date(collectedAt).getTime() > ttlHours * 60 * 60 * 1000;
}

function saveResponse(state, request, response, { maxNullAttempts }) {
  const keyName = pairKey(request);
  const previousNullAttempts = Number(state.incomplete[keyName]?.nullAttempts || 0);
  const row = { ...request, collectedAt: new Date().toISOString(), response };
  if (isCompleteResponse(response)) {
    state.completed[keyName] = { ...row, status: 'resolved' };
    delete state.incomplete[keyName];
    delete state.failed[keyName];
  } else {
    const nullAttempts = previousNullAttempts + 1;
    state.incomplete[keyName] = {
      ...row,
      nullAttempts,
      status: nullAttempts >= maxNullAttempts ? 'exhausted_null_total_count' : 'retryable_null_total_count'
    };
    delete state.completed[keyName];
    delete state.failed[keyName];
  }
}

function isCompleteResponse(response) {
  return response && response.totalCount != null && Number.isFinite(Number(response.totalCount));
}

function buildFailure(error) {
  return {
    message: String(error.message || error),
    status: error.status || null,
    requestId: extractRequestId(error.body || error.message || ''),
    body: error.body || null
  };
}

function extractRequestId(text) {
  const match = String(text).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0] : null;
}

async function writeStateAndReports({ state, outDir, stateFile }) {
  state.updatedAt = new Date().toISOString();
  const stamp = timestamp(new Date());
  await writeJsonAtomic(stateFile, state);
  const raw = buildCumulativeRaw(state);
  await writeJsonAtomic(path.join(outDir, 'wordstat-cumulative.json'), raw);
  await writeTextAtomic(path.join(outDir, 'wordstat-cumulative.md'), buildMarkdownSummary(state));
  await writeJsonAtomic(path.join(outDir, `wordstat-summary-${stamp}.json`), buildSummary(state, { outDir, stateFile }));
}

function buildCumulativeRaw(state) {
  return {
    collectedAt: state.updatedAt,
    source: 'Yandex Search API Wordstat',
    apiVersion: state.apiVersion,
    request: state.request,
    results: [...Object.values(state.completed), ...Object.values(state.incomplete)],
    failures: Object.values(state.failed),
    quota: state.quota
  };
}

export function buildSummary(state, { outDir = null, stateFile = null } = {}) {
  const completed = Object.values(state.completed || {});
  const incomplete = Object.values(state.incomplete || {});
  const failed = Object.values(state.failed || {});
  const requestedPairs = (state.request?.phrases?.length || 0) * (state.request?.regions?.length || 0);
  const topSeedTotals = completed
    .map((item) => ({ phrase: item.phrase, region: item.region, count: Number(item.response?.totalCount || 0) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
  const expanded = new Map();
  for (const item of completed) {
    for (const row of item.response?.results || []) {
      const phrase = String(row.phrase || '').toLowerCase();
      if (!phrase) continue;
      expanded.set(`${phrase} [${item.region}]`, Math.max(expanded.get(`${phrase} [${item.region}]`) || 0, Number(row.count || 0)));
    }
  }
  return {
    ok: failed.length === 0,
    run: { updatedAt: state.updatedAt, outDir, stateFile },
    coverage: {
      requestedPairs,
      completedPairs: completed.length,
      incompletePairs: incomplete.length,
      retryableNullPairs: incomplete.filter((item) => item.status === 'retryable_null_total_count').length,
      exhaustedNullPairs: incomplete.filter((item) => item.status === 'exhausted_null_total_count').length,
      failedPairs: failed.length,
      remainingPairs: Math.max(requestedPairs - completed.length, 0)
    },
    quota: state.quota,
    insights: {
      topSeedTotals,
      topExpandedPhrases: [...expanded.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([phrase, count]) => ({ phrase, count }))
    },
    errors: failed.map((item) => ({ phrase: item.phrase, region: item.region, error: item.error })),
    nextAction: buildNextAction({ incomplete, failed, outDir })
  };
}

function buildNextAction({ incomplete, failed, outDir }) {
  if (!incomplete.length && !failed.length) return null;
  const hasExhaustedNull = incomplete.some((item) => item.status === 'exhausted_null_total_count');
  const forceFlag = hasExhaustedNull ? ' --force-retry-null' : '';
  return `wordstat-di --retry-incomplete${forceFlag} --out-dir ${outDir || './docs/analysis/wordstat'}`;
}

function buildMarkdownSummary(state) {
  const summary = buildSummary(state);
  const lines = ['# Wordstat Demand Intelligence', ''];
  lines.push(`Updated: ${summary.run.updatedAt}`);
  lines.push(`Coverage: ${summary.coverage.completedPairs}/${summary.coverage.requestedPairs} completed, ${summary.coverage.incompletePairs} incomplete, ${summary.coverage.failedPairs} failed`);
  lines.push('');
  lines.push('## Top seed totals');
  for (const row of summary.insights.topSeedTotals) lines.push(`- ${row.phrase} [${row.region}]: ${formatNumber(row.count)}`);
  lines.push('');
  lines.push('## Top expanded phrases');
  for (const row of summary.insights.topExpandedPhrases) lines.push(`- ${row.phrase}: ${formatNumber(row.count)}`);
  if (summary.nextAction) {
    lines.push('');
    lines.push('## Next action');
    lines.push(`\`${summary.nextAction}\``);
  }
  lines.push('');
  return lines.join('\n');
}

function exportIncompletePhrases(state) {
  return [...new Set([...Object.values(state.incomplete || {}), ...Object.values(state.failed || {})].map((item) => item.phrase).filter(Boolean))];
}

async function writeJsonAtomic(file, value) {
  await writeTextAtomic(file, JSON.stringify(value, null, 2));
}

async function writeTextAtomic(file, value) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, value);
  await fs.rename(tmp, file);
}

function inputFingerprint({ phrases, regions, numPhrases }) {
  const payload = JSON.stringify({ phrases: [...phrases].sort(), regions: [...regions].map(String).sort(), numPhrases: Number(numPhrases) });
  return createHash('sha256').update(payload).digest('hex');
}

function pairKey({ phrase, region, numPhrases }) {
  return `${phrase}\u0000${String(region)}\u0000${Number(numPhrases || DEFAULT_NUM_PHRASES)}`;
}

function timestamp(date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}-${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}${String(date.getSeconds()).padStart(2, '0')}`;
}

function formatNumber(value) {
  return new Intl.NumberFormat('ru-RU').format(value);
}

function printHelp() {
  console.log(`Usage:
  wordstat-di --phrases "куда вложить деньги,инвестиционный портфель" --regions 225,213 --resume
  wordstat-di --phrases-file seeds.txt --out-dir docs/analysis/wordstat --max-requests 50
  wordstat-di --retry-incomplete --out-dir docs/analysis/wordstat
  wordstat-di --export-incomplete-phrases --out-dir docs/analysis/wordstat
  wordstat-di --summary-only --out-dir docs/analysis/wordstat

Reliability flags:
  --max-retries N          Retries for 429/5xx/network failures. Default: WORDSTAT_MAX_RETRIES or 2.
  --retry-base-ms N        Initial backoff delay. Default: 1200.
  --retry-max-ms N         Max backoff delay and cooldown marker. Default: 15000.
  --retry-incomplete       Re-fetch incomplete and failed pairs.
  --force-retry-null       Re-fetch exhausted null-total rows too.
  --max-null-attempts N    Move null totalCount rows to exhausted after N attempts. Default: 3.
  --refresh-stale          Re-fetch completed pairs even if cached.
  --cache-ttl-hours N      Treat completed cached pairs older than N hours as stale.
  --dry-run                Read state and print summary without API calls.
  --json                   JSON output is the default; kept for agent-friendly CLI compatibility.
  --mock-file FILE         Test fixture; no network/API key required.

Auth:
  WORDSTAT_API_KEY or YANDEX_SEARCH_API_KEY env var, or ${DEFAULT_SECRET_PATH}
`);
}
