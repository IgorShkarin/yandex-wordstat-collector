---
name: wordstat
description: Collect reliable Yandex Wordstat frequencies for SEO, demand research, market sizing, and keyword analysis. Use when the user mentions wordstat, вордстат, частотность, частоты фраз, спрос по ключевым словам, top requests, keyword research, SEO demand, Yandex Search API Wordstat, or wants resumable Wordstat collection with retry/quota handling.
---

# Wordstat

Use the bundled `wordstat-di` collector for Yandex Wordstat work. Prefer reliable state and coverage reporting over raw API calls.

## Quick Start

```bash
node ./bin/wordstat.js \
  --phrases "куда вложить деньги,робо эдвайзер" \
  --regions 225,213 \
  --out-dir docs/analysis/wordstat \
  --max-requests 50
```

## Required Reporting

Always report:

- requested phrase-region pairs;
- completed pairs;
- incomplete pairs, especially `totalCount: null`;
- failed pairs and request IDs when present;
- quota ledger;
- top seed totals;
- top expanded phrases;
- exact next command when incomplete or failed pairs remain.

## Reliability Rules

- Never treat `totalCount: null` as completed.
- Use `--retry-incomplete` to recover incomplete and failed pairs.
- Use `--export-incomplete-phrases` when smaller batches are needed.
- Use `--summary-only` for read-only status checks.
- Treat Yandex API `403 Permission denied` as an access setup issue first: check service-account role `search-api.webSearch.user`, API-key scope `yc.search-api.execute`, and active billing.
- Do not print API keys.

## References

- Read `references/wordstat-api.md` for state schema, CLI flags, and known pitfalls.
