import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCli } from '../lib/cli.js';

async function runQuiet(args) {
  const original = console.log;
  console.log = () => {};
  try {
    await runCli(args);
  } finally {
    console.log = original;
  }
}

test('classifies complete, incomplete, and failed pairs separately', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wordstat-di-'));
  const mock = path.join(tmp, 'mock.json');
  await fs.writeFile(mock, JSON.stringify({
    'alpha\u0000225\u0000200': { response: { totalCount: 42, results: [{ phrase: 'alpha', count: 42 }] } },
    'beta\u0000225\u0000200': { response: { totalCount: null, results: [] } },
    'gamma\u0000225\u0000200': { error: { status: 429, message: 'quota blocked requestId 11111111-1111-1111-1111-111111111111' } }
  }));

  await runQuiet(['--phrases', 'alpha,beta,gamma', '--regions', '225', '--out-dir', tmp, '--mock-file', mock]);
  const state = JSON.parse(await fs.readFile(path.join(tmp, 'wordstat-state-v2.json'), 'utf8'));
  assert.equal(Object.keys(state.completed).length, 1);
  assert.equal(Object.keys(state.incomplete).length, 1);
  assert.equal(Object.keys(state.failed).length, 1);
  assert.equal(Object.values(state.incomplete)[0].status, 'retryable_null_total_count');
  assert.equal(state.quota.quotaBlocked, 1);
});

test('summary-only preserves coverage from state', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wordstat-di-'));
  const mock = path.join(tmp, 'mock.json');
  await fs.writeFile(mock, JSON.stringify({
    'alpha\u0000225\u0000200': { response: { totalCount: 42, results: [] } },
    'beta\u0000225\u0000200': { response: { totalCount: null, results: [] } }
  }));

  await runQuiet(['--phrases', 'alpha,beta', '--regions', '225', '--out-dir', tmp, '--mock-file', mock]);
  const cumulative = JSON.parse(await fs.readFile(path.join(tmp, 'wordstat-cumulative.json'), 'utf8'));
  assert.equal(cumulative.results.length, 2);
  assert.equal(cumulative.failures.length, 0);
});

test('null totalCount becomes exhausted after max null attempts', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wordstat-di-'));
  const mock = path.join(tmp, 'mock.json');
  await fs.writeFile(mock, JSON.stringify({
    'beta\u0000225\u0000200': { response: { totalCount: null, results: [] } }
  }));

  await runQuiet(['--phrases', 'beta', '--regions', '225', '--out-dir', tmp, '--mock-file', mock, '--max-null-attempts', '2']);
  await runQuiet(['--phrases', 'beta', '--regions', '225', '--out-dir', tmp, '--mock-file', mock, '--max-null-attempts', '2', '--force-retry-null']);
  const state = JSON.parse(await fs.readFile(path.join(tmp, 'wordstat-state-v2.json'), 'utf8'));
  assert.equal(Object.values(state.incomplete)[0].status, 'exhausted_null_total_count');
  assert.equal(Object.values(state.incomplete)[0].nullAttempts, 2);
});

test('retry-incomplete reuses phrases and regions from state', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wordstat-di-'));
  const mock = path.join(tmp, 'mock.json');
  await fs.writeFile(mock, JSON.stringify({
    'beta\u0000225\u0000200': { response: { totalCount: null, results: [] } }
  }));

  await runQuiet(['--phrases', 'beta', '--regions', '225', '--out-dir', tmp, '--mock-file', mock]);
  await runQuiet(['--retry-incomplete', '--out-dir', tmp, '--mock-file', mock]);
  const state = JSON.parse(await fs.readFile(path.join(tmp, 'wordstat-state-v2.json'), 'utf8'));
  assert.equal(state.request.phrases[0], 'beta');
  assert.equal(Object.values(state.incomplete)[0].nullAttempts, 2);
});
