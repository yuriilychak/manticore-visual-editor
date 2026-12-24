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
}
