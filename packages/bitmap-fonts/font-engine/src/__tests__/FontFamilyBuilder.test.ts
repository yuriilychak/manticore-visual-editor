import { CompositeGlyphEffect } from '@snowb/export-core';
import type { GlyphLayerCache } from '@snowb/project-core';
import assert from 'node:assert/strict';
import test from 'node:test';

import { CompositeAtlasBuilder } from '../CompositeAtlasBuilder';
import { FillType, ImageEffectFlag } from '../enums';
import { FontFamilyBuilder } from '../FontFamilyBuilder';
import type { GenerationInput, Resources } from '../types';

test('rebuilds legacy baked gradients and hollow image strokes but reuses current masks', async (t) => {
  const images: { effectFlags: ImageEffectFlag }[] = [];
  const input = {
    project: { outputFont: { size: 24 } },
    sizes: [24],
    groups: [],
    images,
    output: { composit: true },
    style: { stroke: { type: FillType.GRADIENT } }
  } as unknown as GenerationInput;
  const effect = CompositeGlyphEffect.Stroke;
  const colors = new Map<number, number>();
  const family = {
    levels: [{ glyphList: [{ effects: new Map([[effect, [{ sprite: 4 }]]]) }] }],
    tints: new Map([[effect, colors]])
  };
  const packed = { filledImageStrokes: false };
  const cache = { data: { packed }, canReuse: () => true, restore: async () => family } as unknown as GlyphLayerCache;
  const build = t.mock.method(CompositeAtlasBuilder.prototype, 'build', async () => ({
    levels: [{ glyphList: [] }],
    imagePreviews: [],
    textPreviews: []
  }));
  const builder = new FontFamilyBuilder({} as Resources, input);
  assert.notEqual(await builder.build(cache), family);
  colors.set(4, 0);
  assert.equal(await builder.build(cache), family);
  colors.clear();
  input.style.stroke.type = FillType.IMAGE;
  assert.equal(await builder.build(cache), family);
  assert.equal(build.mock.callCount(), 1);

  images.push({ effectFlags: ImageEffectFlag.STROKE });
  assert.notEqual(await builder.build(cache), family);
  packed.filledImageStrokes = true;
  assert.equal(await builder.build(cache), family);
  assert.equal(build.mock.callCount(), 2);
});
