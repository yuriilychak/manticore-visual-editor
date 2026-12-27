import { expect, jest, test } from '@jest/globals';

import { createImageGlyph } from '../../../../../__tests__/image-glyph-fixture';

import { editReducer, INITIAL_STATE } from '../../reducer';

import { applyPackingBatch } from '../actions/packing-actions';
import { createGlyphGroup } from '../glyph-groups';
import { glyphStore$ } from '../glyph-store';
import { applyAllDrafts } from '../pending-drafts';
import { projectStore$ } from '../project-store';

jest.mock('@snowb/browser-core', () => ({}));
jest.mock('../style-store', () => ({}));
jest.mock('../actions/packing-actions', () => ({
  applyPackingBatch: jest.fn((apply: () => void) => apply()),
  packStyle: jest.fn(),
  throttlePack: jest.fn()
}));

test('Apply All commits valid rows in one batch using current image IDs and preview metrics', () => {
  projectStore$.glyphGroups.set([
    createGlyphGroup('Latin', 'A'),
    { ...createGlyphGroup('Greek', ''), pendingApply: true }
  ]);
  const image = { ...createImageGlyph('★'), pendingApply: true };
  const invalid = createImageGlyph('X');
  glyphStore$.imageGlyphs.set([invalid, image]);
  let state = editReducer(INITIAL_STATE, {
    type: 'changeGroup',
    name: 'Latin',
    base: { size: 24 },
    patch: { size: 0 }
  });
  state = editReducer(state, { type: 'changeImage', uid: image.uid, base: { xOffset: 0 }, patch: { xOffset: 9 } });
  state = editReducer(state, { type: 'changeImage', uid: invalid.uid, base: { scale: 1 }, patch: { scale: 11 } });
  for (const yOffset of [7, 0]) {
    state = editReducer(state, { type: 'changeImage', uid: image.uid, base: { yOffset: 0 }, patch: { yOffset } });
  }
  expect(state.imageDrafts.get(image.uid)).toEqual({ xOffset: 9 });
  glyphStore$.imageGlyphs.set([image, invalid]);
  glyphStore$.imageGlyphs[0].adjustMetric.yOffset.set(3);

  applyAllDrafts(state, (action) => {
    state = editReducer(state, action);
  });

  expect(applyPackingBatch).toHaveBeenCalledTimes(1);
  expect(projectStore$.glyphGroups.get()[1]).toMatchObject({
    name: 'Greek',
    text: expect.stringContaining('Ω'),
    pendingApply: false
  });
  expect(projectStore$.glyphGroups.get()[0].text).toContain('★');
  expect(glyphStore$.imageGlyphs.get()[0]).toMatchObject({
    selected: true,
    pendingApply: false,
    adjustMetric: { xOffset: 9, yOffset: 3 }
  });
  expect(glyphStore$.imageGlyphs.get()[1].scale).toBe(1);
  expect(state.groupDrafts.get('Latin')).toEqual({ size: 0 });
  expect(state.imageDrafts.get(invalid.uid)).toEqual({ scale: 11 });
  expect(state.imageDrafts.has(image.uid)).toBe(false);
});
