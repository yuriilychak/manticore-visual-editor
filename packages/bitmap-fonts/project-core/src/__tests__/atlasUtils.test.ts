import assert from 'node:assert/strict';
import test from 'node:test';

import { packedAtlasKeys, RECOMPUTE_PLACEMENT } from '../atlasUtils';
import type { AtlasKeyInputs } from '../types';

const inputs: AtlasKeyInputs = {
  baked: true,
  groups: [],
  layout: { padding: 2, page: 1, spacing: 0 },
  globalAdjustMetric: { xOffset: 0, yOffset: 0, xAdvance: 0 },
  font: { size: 24, top: 1.5, alphabetic: 20 },
  outputFont: undefined,
  glyphs: []
};

test('persisted u32 keys are stable across property order and optional fields', () => {
  const expected = { key: 3852160886, placementKey: 405660127 };
  assert.deepEqual(packedAtlasKeys(inputs, RECOMPUTE_PLACEMENT), expected);
  assert.deepEqual(
    packedAtlasKeys(
      { ...inputs, layout: { page: 1, spacing: -0, padding: 2, packWidth: undefined } },
      RECOMPUTE_PLACEMENT
    ),
    expected
  );
});

test('generation can reuse saved placement while checking live settings', () => {
  const saved = packedAtlasKeys(inputs, RECOMPUTE_PLACEMENT);
  const unplaced = { ...inputs, font: { ...inputs.font, top: 0 } };
  assert.notEqual(packedAtlasKeys(unplaced, RECOMPUTE_PLACEMENT).key, saved.key);
  assert.deepEqual(packedAtlasKeys(unplaced, saved.placementKey), saved);
  assert.notEqual(packedAtlasKeys({ ...unplaced, baked: false }, saved.placementKey).key, saved.key);
});

test('both unsigned placement key boundaries can be reused', () => {
  for (const key of [0, 0xffffffff]) {
    assert.equal(packedAtlasKeys(inputs, key).placementKey, key);
  }
});
