#!/usr/bin/env node
import { runCli } from '../lib/cli.js';

runCli(process.argv.slice(2)).catch((error) => {
  console.error(String(error.message || error).replace(/(Api-Key\s+)[^\s"']+/gi, '$1[REDACTED]'));
  process.exit(1);
});
