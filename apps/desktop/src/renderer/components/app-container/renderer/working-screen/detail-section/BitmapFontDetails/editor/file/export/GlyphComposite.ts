import type { CompositeGlyphEffect, CompositeGlyphLayer } from '@snowb/export-core';

export interface GlyphPixelLayer {
  layer: CompositeGlyphLayer;
  pixels: Uint8Array;
}

/** The ordered RGBA layers of one glyph, independent of atlas placement. */
export class GlyphComposite {
  readonly effects = new Map<CompositeGlyphEffect, GlyphPixelLayer[]>();

  constructor(
    readonly width: number,
    readonly height: number,
    readonly tints: ReadonlyMap<CompositeGlyphEffect, ReadonlyMap<number, string>> = new Map()
  ) {}

  add(effect: CompositeGlyphEffect, layer: CompositeGlyphLayer, pixels: Uint8Array): void {
    if (pixels.length !== layer.width * layer.height * 4) throw new Error('Invalid glyph layer pixels');
    let layers = this.effects.get(effect);
    if (!layers) {
      layers = [];
      this.effects.set(effect, layers);
    }
    layers.push({ layer: { ...layer }, pixels });
  }

  /** Paint effects in display order, then return the baked glyph as RGBA bytes. */
  bake(): Uint8Array {
    if (this.width <= 0 || this.height <= 0) return new Uint8Array();
    const canvas = new OffscreenCanvas(this.width, this.height);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    for (const [effect, layers] of this.effects)
      for (const { layer, pixels } of layers) {
        const source = new OffscreenCanvas(layer.width, layer.height);
        const sourceContext = source.getContext('2d')!;
        const image = sourceContext.createImageData(layer.width, layer.height);
        image.data.set(pixels);
        sourceContext.putImageData(image, 0, 0);
        const color = this.tints.get(effect)?.get(layer.sprite);
        if (color) {
          sourceContext.globalCompositeOperation = 'source-in';
          sourceContext.fillStyle = color;
          sourceContext.fillRect(0, 0, layer.width, layer.height);
        }
        context.drawImage(source, layer.xOffset, layer.yOffset);
      }
    return new Uint8Array(context.getImageData(0, 0, this.width, this.height).data);
  }
}
