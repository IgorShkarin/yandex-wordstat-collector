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

## Yandex Cloud / AI Studio Access Checklist

For Wordstat, a generic AI Studio API key is not enough. Before assuming the
collector is broken, check all three access layers:

1. Service account role on the folder: `search-api.webSearch.user`.
2. API key scope: `yc.search-api.execute`.
3. Active Yandex Cloud billing.

If the API returns `403 Permission denied` with `resource-manager.folder`,
`resource-manager.cloud`, or `organization-manager.organization`, report it as
an access/billing issue first. Include the request ID, but never print the API
key.

After fixing roles, key scope, or billing, retry saved failures with:

```bash
node ./bin/wordstat.js --retry-incomplete --out-dir docs/analysis/wordstat
```

## Public Repo Positioning

The public differentiator is reliability under quota pressure:

- retries and backoff;
- honest partial progress;
- deterministic JSON envelope;
- Codex skill included;
- future MCP wrapper.
