import { afterEach, expect, jest, test } from '@jest/globals';
import {
  blurGlyphPixels,
  createBasicGlyphBinary,
  getBakedGlyphPreview,
  getGlyphPreviewDrawList,
  setGlyphInnerShadow,
  setGlyphOutline,
  setGlyphShadow,
  setImageGlyphGradient,
  setImageGlyphGradientEffects,
  setImageGlyphOutlineShadow,
  setImageGlyphOutlineShadowGradient
} from '@snowb/export-core/compositor-wasm';
import { packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { renderPatternMask } from '../../../utils/patternRaster';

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
  createBasicGlyphBinary: jest.fn(),
  getBakedGlyphPreview: jest.fn(),
  getGlyphPreviewDrawList: jest.fn(),
  outlineGlyphPixels: jest.fn(),
  setGlyphOutline: jest.fn(),
  setGlyphInnerShadow: jest.fn(),
  setGlyphShadow: jest.fn(),
  setImageGlyphGradient: jest.fn(),
  setImageGlyphGradientEffects: jest.fn(),
  setImageGlyphOutlineShadow: jest.fn(),
  setImageGlyphOutlineShadowGradient: jest.fn()
}));
jest.mock('../../../utils/patternRaster', () => ({ renderPatternMask: jest.fn() }));

test('image pattern fill sends the basic raster and selected pattern to Rust', async () => {
  const drawImage = jest.fn();
  const save = jest.fn();
  const restore = jest.fn();
  class FakeCanvas {
    readonly width = 1;
    readonly height = 1;
    getContext() {
      return { drawImage, save, restore };
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: FakeCanvas });
  const pattern = {} as ImageBitmap;
  jest.mocked(renderPatternMask).mockResolvedValue(new FakeCanvas() as unknown as OffscreenCanvas);
  const style = { fill: { type: 2, patternTexture: { scale: 1.5, repetition: 'repeat-x' } } } as StyleData;
  await renderImageGlyphEffects(new FakeCanvas() as unknown as OffscreenCanvas, IMAGE_FILL, style, 1, {
    fill: pattern,
    stroke: null
  });
  expect(renderPatternMask).toHaveBeenCalledWith(expect.any(FakeCanvas), pattern, 1.5, 'repeat-x');
  expect(drawImage).toHaveBeenCalledTimes(2);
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setGlyphInnerShadow).mockResolvedValue(new Uint8Array([2]));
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
  expect(createBasicGlyphBinary).toHaveBeenCalledWith(0, expect.any(Uint8Array));
  expect(setGlyphInnerShadow).toHaveBeenCalledWith(new Uint8Array([1]), 0, {
    blur: 0,
    offsetX: 1,
    offsetY: 0,
    color: new Uint8Array([0, 0, 0, 255])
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setImageGlyphGradientEffects).mockResolvedValue(new Uint8Array([2]));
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
  expect(setImageGlyphGradientEffects).toHaveBeenCalledWith(new Uint8Array([1]), 0, effect, {
    kind: 0,
    angle: 0,
    stops: [
      { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
      { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
    ]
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
    jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
    jest.mocked(setGlyphShadow).mockResolvedValue(new Uint8Array([2]));
    jest.mocked(getBakedGlyphPreview).mockResolvedValue({ xOffset: -1, yOffset: 0, pixels: bakedPixels });
    const style = { shadow: { blur, offsetX: -1, offsetY: 0, color: '#091e50c8' } } as StyleData;

    const result = await renderImageGlyphEffects(
      new FakeCanvas(2, 1) as unknown as OffscreenCanvas,
      IMAGE_SHADOW,
      style
    );

    expect(createBasicGlyphBinary).toHaveBeenCalledWith(
      0,
      packGlyphPixels({ width: 2, height: 1, pixels: new Uint8Array(sourcePixels) })
    );
    expect(setGlyphShadow).toHaveBeenCalledWith(new Uint8Array([1]), 0, {
      blur,
      offsetX: -1,
      offsetY: 0,
      color: new Uint8Array([9, 30, 80, 200])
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

test('solid image outline uses the Rust baked preview', async () => {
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setGlyphOutline).mockResolvedValue(new Uint8Array([2]));
  jest.mocked(getBakedGlyphPreview).mockResolvedValue({
    xOffset: -2,
    yOffset: -2,
    pixels: packGlyphPixels({ width: 5, height: 5, pixels: new Uint8Array(100).fill(90) })
  });
  const style = { stroke: { type: 0, width: 1.5, color: '#091e50c8' } } as StyleData;

  const result = await renderImageGlyphEffects(new FakeCanvas(1, 1) as unknown as OffscreenCanvas, IMAGE_STROKE, style);

  expect(setGlyphOutline).toHaveBeenCalledWith(new Uint8Array([1]), 0, {
    width: 1.5,
    color: new Uint8Array([9, 30, 80, 200])
  });
  expect(setGlyphShadow).not.toHaveBeenCalled();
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setImageGlyphOutlineShadow).mockResolvedValue(new Uint8Array([2]));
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

  expect(setImageGlyphOutlineShadow).toHaveBeenCalledWith(
    new Uint8Array([1]),
    0,
    { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
    { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]) }
  );
  expect(setGlyphOutline).not.toHaveBeenCalled();
  expect(setGlyphShadow).not.toHaveBeenCalled();
  expect(result).toMatchObject({ padding: 4, canvas: { width: 9, height: 9 } });
  expect(putImageData).toHaveBeenCalledWith(expect.anything(), 1, 1);
});

test('fractional shadow offset uses Rust draw commands at float positions', async () => {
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setGlyphShadow).mockResolvedValue(new Uint8Array([2]));
  const packed = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array(pixels) });
  jest.mocked(getGlyphPreviewDrawList).mockResolvedValue([
    { kind: 'shadow', x: 0.5, y: 0, color: new Uint8Array([9, 30, 80, 200]), pixels: packed },
    { kind: 'basic', x: 0, y: 0, color: new Uint8Array(4), pixels: packed }
  ]);
  const style = { shadow: { blur: 0, offsetX: 0.5, offsetY: 0, color: '#091e50c8' } } as StyleData;

  const result = await renderImageGlyphEffects(new FakeCanvas(1, 1) as unknown as OffscreenCanvas, IMAGE_SHADOW, style);

  expect(setGlyphShadow).toHaveBeenCalledWith(new Uint8Array([1]), 0, {
    blur: 0,
    offsetX: 0.5,
    offsetY: 0,
    color: new Uint8Array([9, 30, 80, 200])
  });
  expect(getGlyphPreviewDrawList).toHaveBeenCalledWith(new Uint8Array([2]));
  expect(blurGlyphPixels).not.toHaveBeenCalled();
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 1.5, 1);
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setImageGlyphGradient).mockResolvedValue(new Uint8Array([2]));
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

  expect(createBasicGlyphBinary).toHaveBeenCalledWith(
    0,
    packGlyphPixels({ width: 2, height: 2, pixels: new Uint8Array(pixels) })
  );
  expect(setImageGlyphGradient).toHaveBeenCalledWith(new Uint8Array([1]), 0, {
    kind: 0,
    angle: 0,
    stops: [
      { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
      { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
    ]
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setImageGlyphGradient).mockResolvedValue(new Uint8Array([2]));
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

  expect(setImageGlyphGradient).toHaveBeenCalledWith(new Uint8Array([1]), 0, {
    kind: 1,
    angle: 23,
    stops: [
      { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
      { offset: 0.35, color: new Uint8Array([0, 255, 0, 255]) },
      { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
    ]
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

  expect(createBasicGlyphBinary).not.toHaveBeenCalled();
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setImageGlyphGradient).mockResolvedValue(new Uint8Array([2]));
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

  expect(setImageGlyphGradient).toHaveBeenCalledWith(new Uint8Array([1]), 0, {
    kind: 0,
    angle: 0,
    stops: [
      { offset: 0, color: new Uint8Array([255, 0, 0, 128]) },
      { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
    ]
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
  jest.mocked(createBasicGlyphBinary).mockResolvedValue(new Uint8Array([1]));
  jest.mocked(setImageGlyphOutlineShadowGradient).mockResolvedValue(new Uint8Array([2]));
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

  expect(setImageGlyphOutlineShadowGradient).toHaveBeenCalledWith(
    new Uint8Array([1]),
    0,
    { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
    { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]) },
    {
      kind: 0,
      angle: 0,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  );
  expect(setImageGlyphGradient).not.toHaveBeenCalled();
  expect(setImageGlyphOutlineShadow).not.toHaveBeenCalled();
  expect(result).toMatchObject({ padding: 4, canvas: { width: 9, height: 9 } });
  expect(putImageData).toHaveBeenCalledWith(expect.anything(), 1, 1);
});
