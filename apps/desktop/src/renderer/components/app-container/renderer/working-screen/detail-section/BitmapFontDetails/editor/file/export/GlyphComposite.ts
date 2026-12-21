import { type CompositeGlyphEffect, CompositeGlyphLayer, type CompositeGlyphLayerData } from '@snowb/export-core';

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
    readonly tints: ReadonlyMap<CompositeGlyphEffect, ReadonlyMap<number, number>> = new Map()
  ) {}

  add(effect: CompositeGlyphEffect, layer: CompositeGlyphLayerData, pixels: Uint8Array): void {
    if (pixels.length !== layer.width * layer.height * 4) throw new Error('Invalid glyph layer pixels');
    let layers = this.effects.get(effect);
    if (!layers) {
      layers = [];
      this.effects.set(effect, layers);
    }
    layers.push({ layer: new CompositeGlyphLayer(layer), pixels });
  }

  /** Composite front to back into the glyph's known pixel bounds. */
  bake(): Uint8Array {
    const output = new Uint8Array(this.width * this.height * 4);
    const effects = [...this.effects];
    for (let effectIndex = effects.length - 1; effectIndex >= 0; effectIndex--) {
      const [effect, layers] = effects[effectIndex];
      for (let layerIndex = layers.length - 1; layerIndex >= 0; layerIndex--) {
        const { layer, pixels } = layers[layerIndex];
        const tint = this.tints.get(effect)?.get(layer.sprite);
        const { xOffset, yOffset, width, height } = layer;
        const offsetX = Math.round(xOffset);
        const offsetY = Math.round(yOffset);
        const minX = Math.max(0, offsetX);
        const minY = Math.max(0, offsetY);
        const maxX = Math.min(this.width, offsetX + width);
        const maxY = Math.min(this.height, offsetY + height);
        for (let y = minY; y < maxY; y++) {
          for (let x = minX; x < maxX; x++) {
            const destination = (y * this.width + x) * 4;
            const frontAlpha = output[destination + 3] / 255;
            if (frontAlpha === 1) continue;
            const source = ((y - offsetY) * width + x - offsetX) * 4;
            let backAlpha = pixels[source + 3] / 255;
            if (backAlpha === 0) continue;
            let backRed = 0;
            let backGreen = 0;
            let backBlue = 0;
            if (tint === undefined) {
              backRed = pixels[source] * backAlpha;
              backGreen = pixels[source + 1] * backAlpha;
              backBlue = pixels[source + 2] * backAlpha;
            }
            if (tint !== undefined) {
              backAlpha *= (tint & 255) / 255;
              backRed = (tint >>> 24) * backAlpha;
              backGreen = ((tint >>> 16) & 255) * backAlpha;
              backBlue = ((tint >>> 8) & 255) * backAlpha;
            }
            if (backAlpha === 0) continue;
            const remaining = 1 - frontAlpha;
            const alpha = frontAlpha + backAlpha * remaining;
            output[destination] = Math.round((output[destination] * frontAlpha + backRed * remaining) / alpha);
            output[destination + 1] = Math.round(
              (output[destination + 1] * frontAlpha + backGreen * remaining) / alpha
            );
            output[destination + 2] = Math.round((output[destination + 2] * frontAlpha + backBlue * remaining) / alpha);
            output[destination + 3] = Math.round(alpha * 255);
          }
        }
      }
    }
    return output;
  }
}
