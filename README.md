# Надежный Yandex Wordstat Collector для повторяемого SEO-исследования

[English version ↓](#english-version)

[![test](https://github.com/IgorShkarin/yandex-wordstat-collector/actions/workflows/test.yml/badge.svg)](https://github.com/IgorShkarin/yandex-wordstat-collector/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >=20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

Надежный сборщик частот Yandex Wordstat для SEO, keyword research, оценки спроса и агентных/Codex workflow.

Он сделан для длинных Wordstat-выгрузок, где обычно больно: лимиты, прерванные запуски, `totalCount: null`, повторный запуск, неполные данные и неясно, можно ли доверять результату.

## Зачем это нужно

Большинство Wordstat-скриптов просто получают данные. Этот проект отвечает на более важный вопрос: данные действительно собраны или запуск только выглядит успешным?

Если частотность влияет на SEO-страницы, market sizing, контент-план или продуктовые ставки, строка с `totalCount: null` не должна считаться прогрессом. Это риск. Collector делает этот риск видимым.

## Возможности

- Yandex Search API Wordstat `topRequests`
- retry с backoff и jitter для `429`, `5xx` и временных сетевых ошибок
- resumable state с отдельными bucket: `completed`, `incomplete`, `failed`
- quota ledger: attempted, succeeded, retried, quota blocked, cooldown marker
- cache semantics через `--cache-ttl-hours` и `--refresh-stale`
- recovery-команды: `--retry-incomplete`, `--export-incomplete-phrases`
- null-result policy: `retryable_null_total_count` и `exhausted_null_total_count`
- atomic state writes для crash-resistant checkpoint
- machine-readable JSON summary и human-readable Markdown
- Codex skill в `skills/wordstat` с экономной оркестрацией субагентов
- SEO-словарь: по 25 существительных, прилагательных и глаголов плюс 25 фраз
- 10 приоритетных рекомендаций для связки `H1 + <p>`-подзаголовок
- тесты на mock fixtures без API-ключа

## Чем отличается

Большинство публичных Wordstat-инструментов оптимизируют первый успешный API-ответ. Этот проект оптимизирует повторяемость под сбоями:

- `totalCount: null` никогда не считается завершенными данными;
- прерванный запуск можно продолжить с последнего сохраненного checkpoint;
- failed и incomplete phrase-region pairs видны и восстановимы;
- summary достаточно структурирован для агентов и достаточно прост для человека;
- Codex skill превращает сбор частот в workflow, а не одноразовый скрипт.

## Быстрый старт

```bash
npm test
node ./bin/wordstat.js \
  --phrases "куда вложить деньги,робо эдвайзер" \
  --regions 225,213 \
  --out-dir docs/analysis/wordstat \
  --max-requests 20
```

Авторизация читается из:

1. `WORDSTAT_API_KEY`
2. `YANDEX_SEARCH_API_KEY`
3. `~/.config/codex-tools/yandex-search-api-key`

Секреты намеренно не печатаются.

## Настройка Yandex Cloud / AI Studio

Для Wordstat нужен не просто любой API-ключ AI Studio. Нужны три вещи:

1. Сервисный аккаунт с ролью `search-api.webSearch.user` на каталоге, где работает Search API.
2. API-ключ этого сервисного аккаунта с областью действия `yc.search-api.execute`.
3. Активный биллинг в Yandex Cloud.

Практический чек:

- назначайте `search-api.webSearch.user` на каталог, а не на страницу самого сервисного аккаунта;
- при создании API-ключа выберите scope `yc.search-api.execute`;
- если API отвечает `403 Permission denied` с `resource-manager.folder` / `cloud` / `organization`, проверьте роль, scope ключа и биллинг;
- если часть пар успела упасть с `403`, после исправления доступа запустите `--retry-incomplete`.

```bash
node ./bin/wordstat.js --retry-incomplete --out-dir docs/analysis/wordstat
```

## CLI

```bash
wordstat-di --phrases "a,b" --regions 225,213
wordstat-di --phrases-file seeds.txt --out-dir docs/analysis/wordstat --max-requests 50
wordstat-di --retry-incomplete --out-dir docs/analysis/wordstat
wordstat-di --export-incomplete-phrases --out-dir docs/analysis/wordstat
wordstat-di --summary-only --out-dir docs/analysis/wordstat
```

Флаги надежности:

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

## Контракт вывода

State хранится в `wordstat-state-v2.json`:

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

Summary использует стабильный JSON envelope:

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

Встроенный skill срабатывает на `wordstat`, `вордстат`, `частотность`, `частоты фраз` и похожие запросы. Скопируйте `skills/wordstat` в `~/.codex/skills/wordstat` или упакуйте его как часть Codex plugin.

Для объемных SEO-задач навык может отдавать младшим экономичным субагентам
независимые операции: нормализацию, дедупликацию, разметку частей речи,
подготовку черновых словарей и проверку полноты. Основной агент выбирает регионы
и лимиты, кластеризует интенты, интерпретирует частоты, проверяет результат и
принимает финальное решение. API-ключи субагентам не передаются, а сбор данных
выполняет CLI.

При запросе SEO-анализа навык дополнительно выдает:

- рекомендуемую связку `H1 + <p>`-подзаголовок;
- ровно 25 существительных, 25 прилагательных и 25 глаголов;
- ровно 25 естественных примеров фраз;
- ровно 10 приоритетных рекомендаций для повышения релевантности страницы.

Частотность не гарантирует позицию в поиске. Навык разделяет данные Wordstat и
сгенерированные рекомендации, избегает переспама и учитывает интент, качество
страницы, конкуренцию, внутреннюю перелинковку и техническое SEO.

Пример запроса:

```text
Use $wordstat to collect Yandex Wordstat frequencies for these phrases, resume partial runs, and report incomplete pairs separately.
```

Пример SEO-запроса:

```text
Используй $wordstat для целевой фразы. Предложи H1 и <p>-подзаголовок, составь SEO-словарь 25/25/25, дай 25 примеров фраз и 10 рекомендаций.
```

## Сценарии

- SEO keyword research для Yandex-first рынков
- региональное расширение семантики
- повторяемые content planning workflows
- оценка спроса через поисковую частотность
- Codex/agent workflows, которым нужен deterministic JSON output

## Roadmap

- поддержка `dynamics`
- поддержка `regions`
- MCP wrapper
- npm publish
- crash-kill integration test

## Лицензия

MIT

---

## English Version

[Русская версия ↑](#надежный-yandex-wordstat-collector-для-повторяемого-seo-исследования)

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
- Codex skill in `skills/wordstat` with cost-aware subagent orchestration
- SEO vocabulary: 25 nouns, 25 adjectives, 25 verbs, and 25 example phrases
- 10 prioritized recommendations for an `H1 + <p>` subtitle pair
- Tests with mock fixtures; no API key required

## What Makes It Different

Most public Wordstat tools optimize for the first successful API response. This project optimizes for repeatable runs under failure:

- `totalCount: null` is never counted as completed data;
- interrupted jobs can continue from the last committed checkpoint;
- failed and incomplete phrase-region pairs are visible and recoverable;
- summaries are machine-readable enough for agents and simple enough for humans;
- the included Codex skill turns the collector into a repeatable workflow, not a one-off script.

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

## Yandex Cloud / AI Studio Setup

Wordstat needs more than a generic AI Studio API key. You need three things:

1. A service account with the `search-api.webSearch.user` role on the folder where Search API runs.
2. An API key for that service account with the `yc.search-api.execute` scope.
3. Active Yandex Cloud billing.

Practical checklist:

- assign `search-api.webSearch.user` to the folder, not to the service-account resource page;
- when creating the API key, select the `yc.search-api.execute` scope;
- if the API returns `403 Permission denied` mentioning `resource-manager.folder`, `cloud`, or `organization`, check the role, key scope, and billing;
- if some phrase-region pairs failed with `403`, fix access and then run `--retry-incomplete`.

```bash
node ./bin/wordstat.js --retry-incomplete --out-dir docs/analysis/wordstat
```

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

For larger SEO jobs, the skill can delegate independent operations to fast,
economical subagents: normalization, deduplication, part-of-speech tagging,
draft vocabulary preparation, and coverage checks. The main agent chooses regions
and request budgets, clusters intent, interprets frequencies, validates the work,
and owns the final decision. API keys are never passed to subagents; the CLI
performs data collection.

For SEO analysis, the skill also returns:

- a recommended `H1 + <p>` subtitle pair;
- exactly 25 nouns, 25 adjectives, and 25 verbs;
- exactly 25 natural example phrases;
- exactly 10 prioritized recommendations for improving page relevance.

Frequency does not guarantee rankings. The skill separates Wordstat observations
from generated recommendations, avoids keyword stuffing, and considers intent,
page quality, competition, internal linking, and technical SEO.

Example prompt:

```text
Use $wordstat to collect Yandex Wordstat frequencies for these phrases, resume partial runs, and report incomplete pairs separately.
```

SEO example:

```text
Use $wordstat for this target phrase. Recommend an H1 and <p> subtitle, create a 25/25/25 SEO vocabulary, provide 25 example phrases, and give 10 recommendations.
```

## Use Cases

- SEO keyword research for Yandex-first markets
- regional keyword expansion
- repeatable content planning workflows
- market sizing from search demand
- Codex/agent workflows that need deterministic JSON outputs

## Roadmap

- `dynamics` support
- `regions` support
- MCP wrapper
- npm publish
- crash-kill integration test

## License

MIT
