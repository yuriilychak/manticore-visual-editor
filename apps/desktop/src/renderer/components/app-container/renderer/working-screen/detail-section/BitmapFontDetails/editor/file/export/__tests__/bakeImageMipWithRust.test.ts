import { afterEach, expect, jest, test } from '@jest/globals';
import { getBakedGlyphPreview } from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { IMAGE_FILL, IMAGE_INNER_SHADOW, IMAGE_SHADOW, IMAGE_STROKE } from '../../../store/legend/imageGlyphEffects';
import type { StyleData } from '../../../store/legend/stores/styleStore';

import { bakeImageMipWithRust } from '../bakeImageMipWithRust';

jest.mock('@snowb/export-core/compositor-wasm', () => ({
  getBakedGlyphPreview: jest.fn()
}));
jest.mock('@snowb/export-core/glyph-build-request', () => ({ createCompositeGlyphFromSettings: jest.fn() }));

afterEach(() => {
  jest.clearAllMocks();
});

const style = {
  fill: {
    type: 1,
    gradient: {
      type: 0,
      angle: 30,
      palette: [
        { offset: 0, color: '#ff000080' },
        { offset: 1, color: '#0000ffff' }
      ]
    }
  },
  stroke: { type: 0, width: 1, color: '#c80a14ff' },
  shadow: { blur: 1, offsetX: 1, offsetY: 1, color: '#091e50c8' }
} as StyleData;

test('uses a matching Rust mip shadow preview at the renderer glyph position', async () => {
  const source = { pixels: new Uint8Array([220, 30, 10, 255]), width: 1, height: 1 };
  const previewPixels = new Uint8Array(3 * 3 * 4);
  previewPixels.set([9, 30, 80, 200], (1 * 3 + 1) * 4);
  const reference = new Uint8Array(5 * 5 * 4);
  reference.set([9, 30, 80, 200], (2 * 5 + 2) * 4);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: -1,
    yOffset: -1,
    pixels: packGlyphPixels({ pixels: previewPixels, width: 3, height: 3 })
  });

  const output = await bakeImageMipWithRust({
    glyphId: 65,
    level: 1,
    source,
    width: 5,
    height: 5,
    x: 2,
    y: 2,
    flags: IMAGE_SHADOW,
    style,
    reference
  });

  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    65,
    [
      { basic: packGlyphPixels(source) },
      {
        basic: packGlyphPixels(source),
        outline: undefined,
        shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]) },
        gradient: undefined
      }
    ],
    'image'
  );
  expect(getBakedGlyphPreview).toHaveBeenCalledWith(new Uint8Array([2]), 1);
  expect(output).toEqual({ pixels: reference, binary: new Uint8Array([2]), cropX: -2, cropY: -2 });
});

test('keeps the composite pixels when the Rust mip outline differs', async () => {
  const source = { pixels: new Uint8Array([220, 30, 10, 255]), width: 1, height: 1 };
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    pixels: packGlyphPixels(source)
  });
  const output = await bakeImageMipWithRust({
    glyphId: 65,
    level: 2,
    source,
    width: 1,
    height: 1,
    x: 0,
    y: 0,
    flags: IMAGE_STROKE,
    style,
    reference: new Uint8Array(4)
  });
  expect(output).toBeNull();
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    65,
    [
      { basic: packGlyphPixels(source) },
      { basic: packGlyphPixels(source) },
      {
        basic: packGlyphPixels(source),
        outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
        shadow: undefined,
        gradient: undefined
      }
    ],
    'image'
  );
});

test('routes combined outline, shadow, and gradient effects through the mip binary', async () => {
  const source = { pixels: new Uint8Array([220, 30, 10, 255]), width: 1, height: 1 };
  const reference = new Uint8Array([220, 30, 10, 255]);
  jest.mocked(createCompositeGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    pixels: packGlyphPixels(source)
  });
  const output = await bakeImageMipWithRust({
    glyphId: 65,
    level: 1,
    source,
    width: 1,
    height: 1,
    x: 0,
    y: 0,
    flags: IMAGE_FILL | IMAGE_STROKE | IMAGE_SHADOW,
    style,
    reference
  });
  expect(output).toEqual({ pixels: reference, binary: new Uint8Array([2]), cropX: 0, cropY: 0 });
  expect(createCompositeGlyphFromSettings).toHaveBeenCalledWith(
    65,
    [
      { basic: packGlyphPixels(source) },
      {
        basic: packGlyphPixels(source),
        outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
        shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]) },
        gradient: {
          kind: 0,
          angle: 30,
          stops: [
            { offset: 0, color: new Uint8Array([255, 0, 0, 128]) },
            { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
          ]
        }
      }
    ],
    'image'
  );
});

test('does not request a mip binary for an unsupported inner shadow', async () => {
  const output = await bakeImageMipWithRust({
    glyphId: 65,
    level: 1,
    source: { pixels: new Uint8Array([220, 30, 10, 255]), width: 1, height: 1 },
    width: 1,
    height: 1,
    x: 0,
    y: 0,
    flags: IMAGE_INNER_SHADOW | IMAGE_SHADOW,
    style,
    reference: new Uint8Array(4)
  });
  expect(output).toBeNull();
  expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
});

test('rejects duplicate gradient stops before creating a mip binary', async () => {
  const duplicateStops = {
    ...style,
    fill: {
      ...style.fill,
      gradient: {
        ...style.fill.gradient,
        palette: [
          { id: 0, offset: 0.5, color: '#ff0000' },
          { id: 1, offset: 0.5, color: '#0000ff' }
        ]
      }
    }
  };
  const output = await bakeImageMipWithRust({
    glyphId: 65,
    level: 1,
    source: { pixels: new Uint8Array([220, 30, 10, 255]), width: 1, height: 1 },
    width: 1,
    height: 1,
    x: 0,
    y: 0,
    flags: IMAGE_FILL,
    style: duplicateStops,
    reference: new Uint8Array(4)
  });
  expect(output).toBeNull();
  expect(createCompositeGlyphFromSettings).not.toHaveBeenCalled();
});
