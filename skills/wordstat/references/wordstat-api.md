# Wordstat Reliability Reference

## State Buckets

- `completed`: response has finite `response.totalCount`.
- `incomplete`: response exists but `response.totalCount == null`.
- `failed`: request failed after retries or hit a non-retryable API error.

Only `completed` rows should be used for demand totals.

## Key Commands

```bash
node ./bin/wordstat.js --summary-only --out-dir docs/analysis/wordstat
node ./bin/wordstat.js --retry-incomplete --out-dir docs/analysis/wordstat
node ./bin/wordstat.js --export-incomplete-phrases --out-dir docs/analysis/wordstat
```

## Auth

Lookup order:

1. `WORDSTAT_API_KEY`
2. `YANDEX_SEARCH_API_KEY`
3. `~/.config/codex-tools/yandex-search-api-key`

Never echo secret values.

## Public Repo Positioning

The public differentiator is reliability under quota pressure:

- retries and backoff;
- honest partial progress;
- deterministic JSON envelope;
- Codex skill included;
- future MCP wrapper.
