# Reliable Yandex Wordstat Collector for Repeatable SEO Research

A reliable Yandex Wordstat collector for batch keyword research, resumable runs, and Codex-powered automation workflows.

Built for long-running SEO jobs: resume interrupted collections, recover state after failures, and keep outputs reproducible instead of babysitting brittle scripts.

## Why This Exists

Most Wordstat scripts fetch data. This one tells you whether the data is actually complete.

If keyword data informs SEO pages, market sizing, content bets, or product strategy, a cached row with `totalCount: null` is not progress. It is risk. This project makes that risk visible.

## Features

- Yandex Search API Wordstat `topRequests`
- Exponential retry with jitter for `429`, `5xx`, and transient failures
- Resumable state with `completed`, `incomplete`, and `failed` buckets
- Quota ledger: attempted, succeeded, retried, quota blocked, cooldown marker
- Cache semantics with `--cache-ttl-hours` and `--refresh-stale`
- Recovery commands: `--retry-incomplete`, `--export-incomplete-phrases`
- Null-result policy: `retryable_null_total_count` and `exhausted_null_total_count`
- Atomic state writes for crash-resistant checkpoints
- Machine-readable JSON summary and human-readable Markdown
- Codex skill packaged in `skills/wordstat`
- Tests with mock fixtures; no API key required

## Quick Start

```bash
npm test
node ./bin/wordstat.js \
  --phrases "куда вложить деньги,робо эдвайзер" \
  --regions 225,213 \
  --out-dir docs/analysis/wordstat \
  --max-requests 20
```

Auth is read from:

1. `WORDSTAT_API_KEY`
2. `YANDEX_SEARCH_API_KEY`
3. `~/.config/codex-tools/yandex-search-api-key`

Secrets are never printed intentionally.

## CLI

```bash
wordstat-di --phrases "a,b" --regions 225,213
wordstat-di --phrases-file seeds.txt --out-dir docs/analysis/wordstat --max-requests 50
wordstat-di --retry-incomplete --out-dir docs/analysis/wordstat
wordstat-di --export-incomplete-phrases --out-dir docs/analysis/wordstat
wordstat-di --summary-only --out-dir docs/analysis/wordstat
```

Reliability flags:

```bash
--max-retries 3
--retry-base-ms 1200
--retry-max-ms 15000
--retry-incomplete
--force-retry-null
--max-null-attempts 3
--refresh-stale
--cache-ttl-hours 168
```

## Output Contract

State is stored in `wordstat-state-v2.json`:

```json
{
  "schemaVersion": 2,
  "inputFingerprint": "sha256...",
  "completed": {},
  "incomplete": {},
  "failed": {},
  "quota": {
    "attempted": 0,
    "succeeded": 0,
    "retried": 0,
    "quotaBlocked": 0,
    "cooldownUntil": null
  }
}
```

Summary output uses a stable envelope:

```json
{
  "ok": true,
  "coverage": {
    "requestedPairs": 10,
      "completedPairs": 8,
      "incompletePairs": 1,
      "retryableNullPairs": 1,
      "exhaustedNullPairs": 0,
      "failedPairs": 1,
    "remainingPairs": 2
  },
  "quota": {},
  "insights": {
    "topSeedTotals": [],
    "topExpandedPhrases": []
  },
  "errors": [],
  "nextAction": "wordstat-di --retry-incomplete --out-dir docs/analysis/wordstat"
}
```

## Codex Skill

The included skill triggers on `wordstat`, `вордстат`, `частотность`, `частоты фраз`, and similar requests. Copy `skills/wordstat` into `~/.codex/skills/wordstat` or package it as part of a Codex plugin.

## Roadmap

- `dynamics` support
- `regions` support
- MCP wrapper
- npm publish
- crash-kill integration test

## License

MIT
