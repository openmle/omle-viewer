// The fixtures copied from omle's shared cases must match omle's originals
// (scripts/sync_shared_cases.mjs). Skipped without an omle checkout beside
// omle-viewer, or OMLE_TESTS_PATH.
import { existsSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
// @ts-expect-error: a plain .mjs script, no types
import { omleTestsPath, staleFixtures } from '../../scripts/sync_shared_cases.mjs';

describe.skipIf(!existsSync(omleTestsPath()))('shared cases', () => {
  test("the fixtures match omle's cases (npm run sync:cases:local to copy them)", () => {
    expect(staleFixtures()).toEqual([]);
  });
});
