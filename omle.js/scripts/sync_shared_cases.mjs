#!/usr/bin/env node
// omle's shared test cases, copied into tests/unit/fixtures: omle, omle-runtime
// and omle.js each run the same cases, and omle holds the originals.
//
//   node scripts/sync_shared_cases.mjs           copy omle's cases over the fixtures
//   node scripts/sync_shared_cases.mjs --check   exit 1 if a fixture differs
//
// OMLE_TESTS_PATH is omle's tests directory (default ../../omle/tests, the
// omle checkout beside omle-viewer).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

/** omle's file (under its tests directory) → the omle.js fixture. */
export const SHARED_CASES = {
  'expression_syntax/cases.json': 'tests/unit/fixtures/expression_syntax_cases.json',
  'define_function/cases.json': 'tests/unit/fixtures/define_function_cases.json',
  'functions/cases.json': 'tests/unit/fixtures/functions_0_3_cases.json',
};

export function omleTestsPath() {
  return resolve(root, process.env.OMLE_TESTS_PATH ?? '../../omle/tests');
}

/** The fixtures that differ from omle's originals (or have none). */
export function staleFixtures(testsPath = omleTestsPath()) {
  const stale = [];
  for (const [src, dst] of Object.entries(SHARED_CASES)) {
    const from = join(testsPath, src);
    const to = join(root, dst);
    if (!existsSync(from)) throw new Error(`no ${from}: set OMLE_TESTS_PATH to omle's tests directory`);
    if (!existsSync(to) || !readFileSync(from).equals(readFileSync(to))) stale.push(dst);
  }
  return stale;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const testsPath = omleTestsPath();
  if (process.argv.includes('--check')) {
    const stale = staleFixtures(testsPath);
    if (stale.length) {
      console.error(`differ from omle's cases (${testsPath}):\n  ${stale.join('\n  ')}\n` +
                    'run: npm run sync:cases:local');
      process.exit(1);
    }
    console.log(`shared cases match omle's (${Object.keys(SHARED_CASES).length} files)`);
  } else {
    for (const [src, dst] of Object.entries(SHARED_CASES)) {
      writeFileSync(join(root, dst), readFileSync(join(testsPath, src)));
    }
    console.log(`copied ${Object.keys(SHARED_CASES).length} case files from ${testsPath}`);
  }
}
