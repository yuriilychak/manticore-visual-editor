import { afterEach, expect, jest, test } from '@jest/globals';
import { blurGlyphPixels, getBakedGlyphPreview } from '@snowb/export-core/compositor-wasm';
import { createGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { patternSettings, renderPatternMask } from '../../../utils/patternRaster';

import {
  IMAGE_FILL,
  IMAGE_INNER_SHADOW,
  IMAGE_SHADOW,
  IMAGE_STROKE,
  renderImageGlyphEffects
} from '../imageGlyphEffects';
import type { StyleData } from '../stores/styleStore';

jest.mock('@snowb/export-core/compositor-wasm', () => ({
  blurGlyphPixels: jest.fn(),
  getBakedGlyphPreview: jest.fn(),
  outlineGlyphPixels: jest.fn()
}));
jest.mock('@snowb/export-core/glyph-build-request', () => ({ createGlyphFromSettings: jest.fn() }));
jest.mock('../../../utils/patternRaster', () => ({ patternSettings: jest.fn(), renderPatternMask: jest.fn() }));

test('plain images retain the basic glyph binary for save and export', async () => {
  const pixels = new Uint8Array([20, 40, 60, 128]);
  const basic = packGlyphPixels({ width: 1, height: 1, pixels });
  class FakeCanvas {
    width = 1;
    height = 1;
    getContext() {
      return {
        getImageData: () => ({ data: pixels }),
        createImageData: () => ({ data: new Uint8ClampedArray(4) }),
        putImageData: jest.fn()
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  const binary = new Uint8Array([1]);
  jest.mocked(createGlyphFromSettings).mockResolvedValue(binary);
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({ pixels: basic, xOffset: 0, yOffset: 0 });
  const result = await renderImageGlyphEffects(new FakeCanvas() as unknown as OffscreenCanvas, 0, {} as StyleData);
  expect(createGlyphFromSettings).toHaveBeenCalledWith({ glyphId: 0, basic });
  expect(result.binary).toBe(binary);
  expect(result.padding).toBe(0);
});

test.each([
  IMAGE_FILL,
  IMAGE_FILL | IMAGE_STROKE | IMAGE_SHADOW,
  IMAGE_FILL | IMAGE_STROKE | IMAGE_SHADOW | IMAGE_INNER_SHADOW
])('image pattern overlay retains the colored basic raster and pattern source for flags %i', async (flags) => {
  const putImageData = jest.fn();
  const basic = new Uint8ClampedArray([0, 0, 255, 128]);
  class FakeCanvas {
    readonly width = 1;
    readonly height = 1;
    getContext() {
      return {
        getImageData: () => ({ data: basic }),
        createImageData: () => ({ data: new Uint8ClampedArray(4) }),
        putImageData
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  const pattern = {} as ImageBitmap;
  const tile = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 0, 0, 128]) });
  const binary = new Uint8Array([2]);
  jest.mocked(patternSettings).mockReturnValue({ scale: 1.5, repetition: 1, raster: tile });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(binary);
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({ xOffset: 0, yOffset: 0, pixels: tile });
  const style = {
    innerShadow: { blur: 1, offsetX: 0.5, offsetY: 0, color: '#000' },
    fill: { type: 2, patternTexture: { scale: 1.5, repetition: 'repeat-x' } },
    stroke: { type: 0, width: 1, color: '#ff0000' },
    shadow: { blur: 0, offsetX: -0.5, offsetY: 0, color: '#000' }
  } as StyleData;
  const result = await renderImageGlyphEffects(new FakeCanvas() as unknown as OffscreenCanvas, flags, style, 1, {
    fill: pattern,
    stroke: null
  });
  expect(patternSettings).toHaveBeenCalledWith(pattern, 1.5, 'repeat-x');
  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(basic) }),
    innerShadow:
      flags & IMAGE_INNER_SHADOW
        ? { blur: 1, offsetX: 0.5, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]), composed: true }
        : undefined,
    pattern: { scale: 1.5, repetition: 1, raster: tile, imageOverlay: true },
    outline: flags & IMAGE_STROKE ? { width: 1, color: new Uint8Array([255, 0, 0, 255]) } : undefined,
    shadow:
      flags & IMAGE_SHADOW
        ? { blur: 0, offsetX: -0.5, offsetY: 0, baseOnly: true, color: new Uint8Array([0, 0, 0, 255]) }
        : undefined
  });
  expect(result.binary).toBe(binary);
  expect(renderPatternMask).not.toHaveBeenCalled();
  expect(putImageData).toHaveBeenCalledTimes(1);
});

test('image inner shadow stores settings in a binary and displays its baked preview', async () => {
  const putImageData = jest.fn();
  class FakeCanvas {
    readonly width = 1;
    readonly height = 1;
    getContext() {
      return {
        drawImage: jest.fn(),
        getImageData: () => ({ data: new Uint8ClampedArray([255, 255, 255, 255]) }),
        createImageData: () => ({ data: new Uint8ClampedArray(4) }),
        putImageData
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    pixels: packGlyphPixels({
      width: 1,
      height: 1,
      pixels: new Uint8Array([0, 0, 0, 255])
    })
  });
  const style = { innerShadow: { blur: 0, offsetX: 1, offsetY: 0, color: '#000000ff' } } as StyleData;
  await renderImageGlyphEffects(new FakeCanvas() as unknown as OffscreenCanvas, IMAGE_INNER_SHADOW, style);
  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 255]) }),
    innerShadow: { blur: 0, offsetX: 1, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
  });
  expect(getBakedGlyphPreview).toHaveBeenCalledWith(new Uint8Array([2]));
  expect(putImageData).toHaveBeenCalled();
});

const originalOffscreenCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
afterEach(() => {
  if (originalOffscreenCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', originalOffscreenCanvas);
  else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  jest.clearAllMocks();
});

test('solid image fill uses a one-stop Rust overlay', async () => {
  const pixels = new Uint8ClampedArray([220, 30, 10, 128]);
  const putImageData = jest.fn();
  class FakeCanvas {
    readonly width = 1;
    readonly height = 1;
    getContext() {
      return {
        getImageData: () => ({ data: pixels }),
        createImageData: () => ({ data: new Uint8ClampedArray(4) }),
        putImageData
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    pixels: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([100, 40, 50, 200]) })
  });
  const style = { fill: { type: 0, color: '#64321980' } } as StyleData;

  const result = await renderImageGlyphEffects(new FakeCanvas() as unknown as OffscreenCanvas, IMAGE_FILL, style);

  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(pixels) }),
    outline: undefined,
    shadow: undefined,
    gradient: {
      kind: 0,
      angle: 0,
      imageOverlay: true,
      stops: [{ offset: 0, color: new Uint8Array([100, 50, 25, 128]) }]
    }
  });
  expect(putImageData).toHaveBeenCalled();
  expect(result).toMatchObject({ padding: 0, canvas: { width: 1, height: 1 } });
  expect(result.binary).toEqual(new Uint8Array([2]));
});

test.each([
  {
    name: 'outline',
    flags: IMAGE_FILL | IMAGE_STROKE,
    effect: { outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) }, shadow: undefined },
    padding: 1
  },
  {
    name: 'shadow',
    flags: IMAGE_FILL | IMAGE_SHADOW,
    effect: {
      outline: undefined,
      shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]) }
    },
    padding: 4
  }
])('image gradient and $name use one Rust batch', async ({ flags, effect, padding }) => {
  const putImageData = jest.fn();
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        getImageData: () => ({ data: new Uint8ClampedArray([220, 30, 10, 255]) }),
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: -padding,
    yOffset: -padding,
    pixels: packGlyphPixels({
      width: 1 + padding * 2,
      height: 1 + padding * 2,
      pixels: new Uint8Array((1 + padding * 2) ** 2 * 4)
    })
  });
  const style = {
    fill: {
      type: 1,
      gradient: {
        type: 0,
        angle: 0,
        palette: [
          { offset: 0, color: '#ff0000' },
          { offset: 1, color: '#0000ff' }
        ]
      }
    },
    stroke: { type: 0, width: 1, color: '#c80a14ff' },
    shadow: { blur: 1, offsetX: 1, offsetY: 1, color: '#091e50c8' }
  } as StyleData;
  await renderImageGlyphEffects(new FakeCanvas(1, 1) as unknown as OffscreenCanvas, flags, style);
  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([220, 30, 10, 255]) }),
    outline: effect.outline,
    shadow: effect.shadow ? { ...effect.shadow, baseOnly: true } : undefined,
    gradient: {
      kind: 0,
      angle: 0,
      imageOverlay: true,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  });
  expect(putImageData).toHaveBeenCalled();
});

test.each([
  { blur: 0, padding: 1 },
  { blur: 1, padding: 4 }
])(
  'shadow-only image with blur $blur sends its raster and effect to Rust and draws the baked result',
  async ({ blur, padding }) => {
    const sourcePixels = new Uint8ClampedArray([220, 30, 10, 255, 10, 180, 50, 128]);
    const putImageData = jest.fn();
    class FakeCanvas {
      constructor(
        readonly width: number,
        readonly height: number
      ) {}
      getContext() {
        return {
          getImageData: () => ({ data: sourcePixels }),
          createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
          putImageData
        };
      }
    }
    Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
    const bakedPixels = packGlyphPixels({ width: 3, height: 1, pixels: new Uint8Array(12).fill(90) });
    jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
    jest.mocked(getBakedGlyphPreview).mockResolvedValue({ xOffset: -1, yOffset: 0, pixels: bakedPixels });
    const style = { shadow: { blur, offsetX: -1, offsetY: 0, color: '#091e50c8' } } as StyleData;

    const result = await renderImageGlyphEffects(
      new FakeCanvas(2, 1) as unknown as OffscreenCanvas,
      IMAGE_SHADOW,
      style
    );

    expect(createGlyphFromSettings).toHaveBeenCalledWith({
      glyphId: 0,
      basic: packGlyphPixels({ width: 2, height: 1, pixels: new Uint8Array(sourcePixels) }),
      outline: undefined,
      shadow: { blur, offsetX: -1, offsetY: 0, color: new Uint8Array([9, 30, 80, 200]), baseOnly: false }
    });
    expect(getBakedGlyphPreview).toHaveBeenCalledWith(new Uint8Array([2]));
    expect(result).toMatchObject({ padding, canvas: { width: 2 + padding * 2, height: 1 + padding * 2 } });
    expect(putImageData).toHaveBeenCalledWith(
      expect.objectContaining({ data: new Uint8ClampedArray(12).fill(90) }),
      padding - 1,
      padding
    );
  }
);

test.each([0, 1, 2])('image outline type %i uses the Rust baked preview', async (type) => {
  const pixels = new Uint8ClampedArray([220, 30, 10, 255]);
  const putImageData = jest.fn();
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        getImageData: () => ({ data: pixels }),
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: -2,
    yOffset: -2,
    pixels: packGlyphPixels({ width: 5, height: 5, pixels: new Uint8Array(100).fill(90) })
  });
  const tile = {
    scale: 1,
    repetition: 0 as const,
    raster: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(pixels) })
  };
  jest.mocked(patternSettings).mockReturnValue(tile);
  const style = {
    stroke: {
      type,
      width: 1.5,
      color: '#091e50c8',
      patternTexture: { scale: 1, repetition: 'repeat' },
      gradient: { type: 1, angle: 0, palette: [{ offset: 0, color: '#091e50c8' }] }
    }
  } as StyleData;

  const result = await renderImageGlyphEffects(
    new FakeCanvas(1, 1) as unknown as OffscreenCanvas,
    IMAGE_STROKE,
    style,
    1,
    { fill: null, stroke: {} as ImageBitmap }
  );

  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(pixels) }),
    outline: {
      width: 1.5,
      color: type === 0 ? new Uint8Array([9, 30, 80, 200]) : new Uint8Array(4),
      ...(type === 1
        ? { gradient: { kind: 1, angle: 0, stops: [{ offset: 0, color: new Uint8Array([9, 30, 80, 200]) }] } }
        : {}),
      ...(type === 2 ? { pattern: tile } : {})
    },
    shadow: undefined
  });
  expect(result).toMatchObject({ padding: 2, canvas: { width: 5, height: 5 } });
  expect(putImageData).toHaveBeenCalledWith(expect.anything(), 0, 0);
});

test('solid outline and blurred shadow use one Rust change batch', async () => {
  const pixels = new Uint8ClampedArray([220, 30, 10, 255]);
  const putImageData = jest.fn();
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        getImageData: () => ({ data: pixels }),
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: -3,
    yOffset: -3,
    pixels: packGlyphPixels({ width: 7, height: 7, pixels: new Uint8Array(196).fill(90) })
  });
  const style = {
    stroke: { type: 0, width: 1, color: '#c80a14ff' },
    shadow: { blur: 1, offsetX: 1, offsetY: 1, color: '#091e50c8' }
  } as StyleData;

  const result = await renderImageGlyphEffects(
    new FakeCanvas(1, 1) as unknown as OffscreenCanvas,
    IMAGE_STROKE | IMAGE_SHADOW,
    style
  );

  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(pixels) }),
    outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
    shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]), baseOnly: true }
  });
  expect(result).toMatchObject({ padding: 4, canvas: { width: 9, height: 9 } });
  expect(putImageData).toHaveBeenCalledWith(expect.anything(), 1, 1);
});

test.each([false, true])('fractional shadow retains float positions with fill %s', async (withFill) => {
  const pixels = new Uint8ClampedArray([220, 30, 10, 255]);
  const drawImage = jest.fn();
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        getImageData: () => ({ data: pixels }),
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: jest.fn(),
        fillRect: jest.fn(),
        drawImage
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  const packed = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(pixels) });
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({ pixels: packed, xOffset: 0, yOffset: 0 });
  const pattern = { scale: 1, repetition: 0 as const, raster: packed };
  jest.mocked(patternSettings).mockReturnValue(pattern);
  const style = {
    fill: { type: 2, patternTexture: { scale: 1, repetition: 'repeat' } },
    shadow: { blur: 0, offsetX: 0.5, offsetY: 0, color: '#091e50c8' }
  } as StyleData;

  const result = await renderImageGlyphEffects(
    new FakeCanvas(1, 1) as unknown as OffscreenCanvas,
    IMAGE_SHADOW | (withFill ? IMAGE_FILL : 0),
    style,
    1,
    { fill: {} as ImageBitmap, stroke: null }
  );

  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(pixels) }),
    ...(withFill ? { pattern: { ...pattern, imageOverlay: true } } : {}),
    outline: undefined,
    shadow: { blur: 0, offsetX: 0.5, offsetY: 0, color: new Uint8Array([9, 30, 80, 200]), baseOnly: withFill }
  });
  expect(getBakedGlyphPreview).toHaveBeenCalledWith(new Uint8Array([2]));
  expect(blurGlyphPixels).not.toHaveBeenCalled();
  expect(drawImage).not.toHaveBeenCalled();
  expect(result).toMatchObject({ padding: 1, canvas: { width: 3, height: 3 } });
});

test('two-stop opaque linear image gradient uses Rust baked preview', async () => {
  const pixels = new Uint8ClampedArray([220, 30, 10, 255, 10, 180, 50, 128, 0, 0, 0, 0, 30, 70, 210, 200]);
  const putImageData = jest.fn();
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        getImageData: () => ({ data: pixels }),
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    pixels: packGlyphPixels({ width: 2, height: 2, pixels: new Uint8Array(16).fill(90) })
  });
  const style = {
    fill: {
      type: 1,
      gradient: {
        type: 0,
        angle: 0,
        palette: [
          { offset: 0, color: '#ff0000' },
          { offset: 1, color: '#0000ff' }
        ]
      }
    }
  } as StyleData;

  const result = await renderImageGlyphEffects(
    new FakeCanvas(2, 2) as unknown as OffscreenCanvas,
    IMAGE_FILL,
    style,
    1,
    { fill: {} as ImageBitmap, stroke: null }
  );

  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 2, height: 2, pixels: new Uint8Array(pixels) }),
    gradient: {
      kind: 0,
      angle: 0,
      imageOverlay: true,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  });
  expect(putImageData).toHaveBeenCalledWith(expect.anything(), 0, 0);
  expect(result).toMatchObject({ padding: 0, canvas: { width: 2, height: 2 } });
});

test('three-stop opaque radial image gradient uses Rust with its stop offsets', async () => {
  const pixels = new Uint8ClampedArray(5 * 5 * 4).fill(128);
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        getImageData: () => ({ data: pixels }),
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: jest.fn()
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    pixels: packGlyphPixels({ width: 5, height: 5, pixels: new Uint8Array(100).fill(90) })
  });
  const style = {
    fill: {
      type: 1,
      gradient: {
        type: 1,
        angle: 23,
        palette: [
          { offset: 0, color: '#ff0000' },
          { offset: 0.35, color: '#00ff00' },
          { offset: 1, color: '#0000ff' }
        ]
      }
    }
  } as StyleData;

  await renderImageGlyphEffects(new FakeCanvas(5, 5) as unknown as OffscreenCanvas, IMAGE_FILL, style);

  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 5, height: 5, pixels: new Uint8Array(pixels) }),
    gradient: {
      kind: 1,
      angle: 23,
      imageOverlay: true,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
        { offset: 0.35, color: new Uint8Array([0, 255, 0, 255]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  });
});

test('duplicate gradient offsets stay on the canvas path', async () => {
  const drawImage = jest.fn();
  const addColorStop = jest.fn();
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        drawImage,
        createLinearGradient: () => ({ addColorStop }),
        fillRect: jest.fn(),
        save: jest.fn(),
        restore: jest.fn()
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  const style = {
    fill: {
      type: 1,
      gradient: {
        type: 0,
        angle: 0,
        palette: [
          { offset: 0, color: '#ff000080' },
          { offset: 0, color: '#0000ffff' }
        ]
      }
    }
  } as StyleData;

  await renderImageGlyphEffects(new FakeCanvas(2, 2) as unknown as OffscreenCanvas, IMAGE_FILL, style, 1, {
    fill: {} as ImageBitmap,
    stroke: null
  });

  expect(createGlyphFromSettings).not.toHaveBeenCalled();
  expect(addColorStop).toHaveBeenCalledTimes(2);
  expect(drawImage).toHaveBeenCalled();
});

test('translucent gradient stops use Rust', async () => {
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        getImageData: () => ({ data: new Uint8ClampedArray(16).fill(128) }),
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: jest.fn()
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: 0,
    yOffset: 0,
    pixels: packGlyphPixels({ width: 2, height: 2, pixels: new Uint8Array(16).fill(90) })
  });
  const style = {
    fill: {
      type: 1,
      gradient: {
        type: 0,
        angle: 0,
        palette: [
          { offset: 0, color: '#ff000080' },
          { offset: 1, color: '#0000ffff' }
        ]
      }
    }
  } as StyleData;

  await renderImageGlyphEffects(new FakeCanvas(2, 2) as unknown as OffscreenCanvas, IMAGE_FILL, style);

  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 2, height: 2, pixels: new Uint8Array(16).fill(128) }),
    gradient: {
      kind: 0,
      angle: 0,
      imageOverlay: true,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 128]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  });
});

test('image gradient, solid outline, and shadow use one Rust batch', async () => {
  const pixels = new Uint8ClampedArray([220, 30, 10, 255]);
  const putImageData = jest.fn();
  class FakeCanvas {
    constructor(
      readonly width: number,
      readonly height: number
    ) {}
    getContext() {
      return {
        getImageData: () => ({ data: pixels }),
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData
      };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  jest.mocked(createGlyphFromSettings).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: -3,
    yOffset: -3,
    pixels: packGlyphPixels({ width: 7, height: 7, pixels: new Uint8Array(196).fill(90) })
  });
  const style = {
    fill: {
      type: 1,
      gradient: {
        type: 0,
        angle: 0,
        palette: [
          { offset: 0, color: '#ff0000' },
          { offset: 1, color: '#0000ff' }
        ]
      }
    },
    stroke: { type: 0, width: 1, color: '#c80a14ff' },
    shadow: { blur: 1, offsetX: 1, offsetY: 1, color: '#091e50c8' }
  } as StyleData;

  const result = await renderImageGlyphEffects(
    new FakeCanvas(1, 1) as unknown as OffscreenCanvas,
    IMAGE_FILL | IMAGE_STROKE | IMAGE_SHADOW,
    style
  );

  expect(createGlyphFromSettings).toHaveBeenCalledWith({
    glyphId: 0,
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(pixels) }),
    outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
    shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]), baseOnly: true },
    gradient: {
      kind: 0,
      angle: 0,
      imageOverlay: true,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  });
  expect(result).toMatchObject({ padding: 4, canvas: { width: 9, height: 9 } });
  expect(putImageData).toHaveBeenCalledWith(expect.anything(), 1, 1);
});
