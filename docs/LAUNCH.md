# Launch Kit

## Short Post

I published `yandex-wordstat-collector`: a reliable Yandex Wordstat collector for repeatable SEO research.

It focuses on the boring but painful part of keyword collection: resume, retries, quota pressure, `totalCount: null`, and deterministic JSON outputs for agents.

Repo: https://github.com/IgorShkarin/yandex-wordstat-collector

## Longer Post

Most Wordstat scripts fetch data. The hard part is knowing whether the run actually finished.

I published `yandex-wordstat-collector`, a small Node.js CLI and Codex skill for Yandex Wordstat keyword research. It separates completed, incomplete, and failed phrase-region pairs, retries `429/5xx`, keeps a quota ledger, writes stable JSON, and makes `totalCount: null` visible instead of silently treating it as progress.

Useful for SEO, market sizing, content planning, and agent workflows.

Repo: https://github.com/IgorShkarin/yandex-wordstat-collector

## Places To Share

- GitHub topic ecosystem: `yandex-wordstat`, `seo`, `keyword-research`
- Russian SEO / marketing chats
- Indie Hackers style build-in-public post
- LinkedIn post about reliable demand-intelligence pipelines
- Telegram product/SEO channels

## First Comment

The main design principle: never confuse saved state with completed data.

If `totalCount` is null, it is not done. The collector keeps that state visible and recoverable.

## Good First Issues

- Add `dynamics` endpoint support.
- Add `regions` endpoint support.
- Add MCP wrapper.
- Add npm package release workflow.
