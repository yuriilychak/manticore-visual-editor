import { engine } from '@bitmap-font/engine';
import { createCanvas } from '@napi-rs/canvas';
import {
  getBakedGlyphPreview,
  getCompositeGlyphDrawLayers,
  scaleImageRaster
} from '@snowb/export-core/compositor-wasm';
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { ImageEffectFlag } from '@snowb/font-engine/enums';
import { scaleGlyphEffectStyle } from '@snowb/font-engine/utils';

import type { StyleData } from '../bitmap-font-details/edit-bitmap-font-dialog/edit-content/store/style-store';

jest.mock('../bitmap-font-details/edit-bitmap-font-dialog/edit-content/store/style-setter-factory', () => ({
  getPatternImage: () => null
}));

test('image fill overlays its colors and stroke expands the drawable source', async () => {
  const originalCanvas = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
  class MockOffscreenCanvas {
    constructor(width: number, height: number) {
      return createCanvas(width, height);
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: MockOffscreenCanvas });
  try {
    const raw = createCanvas(3, 3);
    const rawCtx = raw.getContext('2d');
    rawCtx.fillStyle = '#808080';
    rawCtx.fillRect(1, 1, 1, 1);
    const style = {
      fill: { type: 0, color: '#ff0000' },
      stroke: { type: 0, color: '#00ff00', width: 1, strokeType: 0 },
      shadow: { blur: 1, offsetX: 0, offsetY: 0, scaleWithFont: false },
      innerShadow: { blur: 1, offsetX: 0, offsetY: 0, scaleWithFont: false }
    } as StyleData;

    const { canvas, padding } = await engine().renderImage(
      raw as unknown as HTMLCanvasElement,
      ImageEffectFlag.FILL | ImageEffectFlag.STROKE,
      style
    );
    const ctx = canvas.getContext('2d')!;
    const center = ctx.getImageData(1 + padding, 1 + padding, 1, 1).data;
    const outline = ctx.getImageData(padding, 1 + padding, 1, 1).data;

    expect(padding).toBe(1);
    expect(canvas.width).toBe(5);
    expect(center[3]).toBe(255);
    expect(center[0]).toBeGreaterThan(center[1]);
    expect(outline[1]).toBeGreaterThan(outline[0]);

    const changing = { ...style, fill: { ...style.fill } };
    const pending = engine().renderImage(raw as unknown as HTMLCanvasElement, ImageEffectFlag.FILL, changing);
    changing.fill.color = '#0000ff';
    const original = (await pending).canvas.getContext('2d')!.getImageData(1, 1, 1, 1).data;
    expect(Array.from(original)).toEqual([255, 0, 0, 255]);

    const css = await engine().renderImage(
      raw as unknown as HTMLCanvasElement,
      ImageEffectFlag.FILL | ImageEffectFlag.STROKE,
      {
        ...style,
        fill: { ...style.fill, color: 'hsl(120 100% 50% / 50%)' },
        stroke: { ...style.stroke, color: 'rebeccapurple' }
      }
    );
    const commands = await getCompositeGlyphDrawLayers(css.binary!, 0);
    const solidStroke = commands.find(({ kind }) => kind === 'outline')!;
    expect(solidStroke.tint).toBe(0x663399ff);
    const centerPixel = (2 * 5 + 2) * 4;
    expect(unpackGlyphPixels(solidStroke.pixels).pixels[centerPixel + 3]).toBe(255);
    const overlay = commands.find(({ kind }) => kind === 'imageOverlay')!;
    expect([...unpackGlyphPixels(overlay.pixels).pixels.slice(16, 20)]).toEqual([0, 255, 0, 128]);

    const translucent = createCanvas(2, 1);
    const source = translucent.getContext('2d');
    source.fillStyle = 'rgba(80,130,210,0.3)';
    source.fillRect(0, 0, 1, 1);
    const sourcePixels = new Uint8Array(source.getImageData(0, 0, 2, 1).data);
    const expected = await scaleImageRaster(packGlyphPixels({ pixels: sourcePixels, width: 2, height: 1 }), 3);
    const preview = await engine().renderImage(translucent as unknown as HTMLCanvasElement, 0, style, 3);
    expect((await getCompositeGlyphDrawLayers(preview.binary, 0))[0].pixels).toEqual(expected);
    await expect(
      engine().renderImage(raw as unknown as HTMLCanvasElement, ImageEffectFlag.SHADOW, {
        ...style,
        shadow: { ...style.shadow, color: '#000', offsetX: 2049 }
      })
    ).rejects.toThrow('bounds');
    await expect(engine().renderImage(raw as unknown as HTMLCanvasElement, 16, style)).rejects.toThrow('flags');

    const zeroWidth = await engine().renderImage(raw as unknown as HTMLCanvasElement, ImageEffectFlag.STROKE, {
      ...style,
      stroke: { ...style.stroke, width: 0 }
    });
    expect(zeroWidth.padding).toBe(0);
    expect((await getCompositeGlyphDrawLayers(zeroWidth.binary!, 0)).map(({ kind }) => kind)).toEqual(['basic']);
    const fractional = await engine().renderImage(raw as unknown as HTMLCanvasElement, ImageEffectFlag.SHADOW, {
      ...style,
      shadow: { ...style.shadow, blur: 0.1, offsetX: 0.6, color: '#000' }
    });
    expect(fractional.padding).toBe(2);
    expect(fractional.canvas.width).toBe(7);

    const scaled = await engine().renderImage(raw as unknown as HTMLCanvasElement, ImageEffectFlag.STROKE, style, 2);
    expect(scaled.canvas.width).toBe(8);
    expect(scaled.padding).toBe(1);
    expect(scaled.canvas.getContext('2d')!.getImageData(3, 3, 1, 1).data[3]).toBeGreaterThan(0);

    const shadowStyle = { ...style, shadow: { ...style.shadow, color: '#0000ff', blur: 0, offsetX: 1 } };
    const shadowed = await engine().renderImage(
      raw as unknown as HTMLCanvasElement,
      ImageEffectFlag.SHADOW,
      shadowStyle
    );
    const shadowPixel = shadowed.canvas
      .getContext('2d')!
      .getImageData(1 + shadowed.padding + 1, 1 + shadowed.padding, 1, 1).data;
    expect(shadowPixel[2]).toBeGreaterThan(200);

    const combined = await engine().renderImage(
      raw as unknown as HTMLCanvasElement,
      ImageEffectFlag.FILL | ImageEffectFlag.INNER_SHADOW | ImageEffectFlag.STROKE | ImageEffectFlag.SHADOW,
      {
        ...style,
        shadow: { ...shadowStyle.shadow, offsetX: -0.5, offsetY: 0.25, blur: 1 },
        innerShadow: { ...style.innerShadow, color: '#11223380', offsetX: 0.5 },
        stroke: {
          ...style.stroke,
          type: 1,
          gradient: {
            ...style.stroke.gradient,
            type: 0,
            angle: 0,
            palette: [
              { id: 1, offset: 0, color: '#ff0000' },
              { id: 2, offset: 1, color: '#00ff00' }
            ]
          }
        }
      }
    );
    expect(combined.binary).toBeDefined();
    const layers = await getCompositeGlyphDrawLayers(combined.binary!, 0);
    expect(layers.map((layer) => layer.kind)).toEqual([
      'shadow', 'outline', 'outline', 'basic', 'imageOverlay', 'innerShadow'
    ]);
    expect(layers[1]).toMatchObject({ index: 0, intrinsicColor: false, tint: 0xff0000ff });
    expect(layers[2]).toMatchObject({ index: 1, intrinsicColor: false, tint: 0x00ff00ff });
    expect(unpackGlyphPixels(layers[1].pixels).pixels[centerPixel + 3]).toBe(255);
    expect(unpackGlyphPixels(layers[2].pixels).pixels[centerPixel + 3]).toBe(128);
    const baked = await getBakedGlyphPreview(combined.binary!);
    const { width, height, pixels } = unpackGlyphPixels(baked.pixels);
    const displayed = combined.canvas
      .getContext('2d')!
      .getImageData(combined.padding + baked.xOffset, combined.padding + baked.yOffset, width, height);
    expect(displayed.data.filter((_, index) => index % 4 === 3)).toEqual(
      new Uint8ClampedArray(pixels.filter((_, index) => index % 4 === 3))
    );

    const transparentEdge = createCanvas(2, 1);
    const edgeCtx = transparentEdge.getContext('2d');
    edgeCtx.fillStyle = '#ff0000';
    edgeCtx.fillRect(0, 0, 1, 1);
    const { canvas: smooth } = await engine().renderImage(transparentEdge as unknown as HTMLCanvasElement, 0, style, 4);
    const edge = (smooth.getContext('2d') as OffscreenCanvasRenderingContext2D).getImageData(3, 0, 1, 1).data;
    expect(edge[3]).toBeGreaterThan(0);
    expect(edge[3]).toBeLessThan(255);
    expect(edge[0]).toBe(255);
    expect(edge[2]).toBe(0);

    const smallDetail = createCanvas(8, 8);
    const detailCtx = smallDetail.getContext('2d');
    detailCtx.fillStyle = '#ff0000';
    detailCtx.fillRect(0, 0, 1, 1);
    const { canvas: reduced } = await engine().renderImage(
      smallDetail as unknown as HTMLCanvasElement,
      0,
      style,
      0.125
    );
    expect(
      (reduced.getContext('2d') as OffscreenCanvasRenderingContext2D).getImageData(0, 0, 1, 1).data[3]
    ).toBeGreaterThan(0);

    const fixedStroke = { ...style, stroke: { ...style.stroke, width: 4, scaleWithFont: false } };
    const proportionalStroke = { ...fixedStroke, stroke: { ...fixedStroke.stroke, scaleWithFont: true } };
    const fixed = await engine().renderImage(
      raw as unknown as HTMLCanvasElement,
      ImageEffectFlag.STROKE,
      await scaleGlyphEffectStyle(fixedStroke, 0.5),
      0.5
    );
    const proportional = await engine().renderImage(
      raw as unknown as HTMLCanvasElement,
      ImageEffectFlag.STROKE,
      await scaleGlyphEffectStyle(proportionalStroke, 0.5),
      0.5
    );
    expect(fixed.canvas.width).toBe(10);
    expect(proportional.canvas.width).toBe(6);
  } finally {
    if (originalCanvas) Object.defineProperty(globalThis, 'OffscreenCanvas', originalCanvas);
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
  }
});

test('stroke width follows the scale-with-font setting at smaller sizes', async () => {
  const style = {
    stroke: { width: 6, scaleWithFont: false },
    shadow: { blur: 4, offsetX: 2, offsetY: 2, scaleWithFont: false },
    innerShadow: { blur: 4, offsetX: 2, offsetY: 2, scaleWithFont: false }
  } as StyleData;
  expect((await scaleGlyphEffectStyle(style, 0.5)).stroke.width).toBe(6);
  expect(
    (await scaleGlyphEffectStyle({ ...style, stroke: { ...style.stroke, scaleWithFont: true } }, 0.5)).stroke.width
  ).toBe(3);
  expect(
    (await scaleGlyphEffectStyle({ ...style, shadow: { ...style.shadow, scaleWithFont: true } }, 0.5)).shadow.blur
  ).toBe(2);
  const scaled = await scaleGlyphEffectStyle(
    {
      ...style,
      innerShadow: { ...style.innerShadow, scaleWithFont: true, offsetY: -1.5 }
    },
    0.5
  );
  expect(scaled.innerShadow).toMatchObject({ blur: 2, offsetX: 1, offsetY: -0.75 });
  await expect(scaleGlyphEffectStyle(style, 0)).rejects.toThrow(RangeError);
});
