import type { FontReference, PathCommand } from '@snowb/font-core';

import type { layoutGlyphPreview } from './compositor';

export interface MetricData {
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}

export interface ExportLayoutData {
  page: number;
  padding: number;
  spacing: number;
  packWidth?: number;
  packHeight?: number;
}

export interface ExportFontData {
  mainFamily: string;
  opentype: FontReference | null;
  size: number;
  lineHeight: number;
  top: number;
  alphabetic: number;
  variationSettings?: Record<string, number>;
}

/**
 * Glyph data for export (unified type for both font and image glyphs)
 */
export interface ExportGlyphData {
  type?: 'text' | 'image';
  letter: string;
  groupYOffset?: number;
  x: number;
  y: number;
  page: number;
  width: number;
  height: number;
  fontWidth: number;
  trimOffsetTop: number;
  trimOffsetLeft: number;
  adjustMetric: MetricData;
  kerning: Record<string, number>;
  effects?: Map<CompositeGlyphEffect, CompositeGlyphLayer[]>;
}

export enum CompositeGlyphEffect {
  Fill = 0,
  Stroke = 1,
  Shadow = 2,
  InnerShadow = 3,
  Image = 4
}

export interface CompositeGlyphLayerData {
  sprite: number;
  x: number;
  y: number;
  width: number;
  height: number;
  xOffset: number;
  yOffset: number;
}

export class CompositeGlyphLayer {
  private readonly values = new Uint16Array(9);
  private readonly view = new DataView(this.values.buffer);

  constructor(data: CompositeGlyphLayerData) {
    this.sprite = data.sprite;
    this.x = data.x;
    this.y = data.y;
    this.width = data.width;
    this.height = data.height;
    this.xOffset = data.xOffset;
    this.yOffset = data.yOffset;
  }

  private setWord(index: number, value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff)
      throw new RangeError('Composite glyph layer value is outside Uint16 range');
    this.values[index] = value;
  }

  get sprite(): number {
    return this.values[0];
  }
  set sprite(value: number) {
    this.setWord(0, value);
  }
  get x(): number {
    return this.values[1];
  }
  set x(value: number) {
    this.setWord(1, value);
  }
  get y(): number {
    return this.values[2];
  }
  set y(value: number) {
    this.setWord(2, value);
  }
  get width(): number {
    return this.values[3];
  }
  set width(value: number) {
    this.setWord(3, value);
  }
  get height(): number {
    return this.values[4];
  }
  set height(value: number) {
    this.setWord(4, value);
  }
  get xOffset(): number {
    return this.view.getFloat32(10, true);
  }
  set xOffset(value: number) {
    this.view.setFloat32(10, value, true);
  }
  get yOffset(): number {
    return this.view.getFloat32(14, true);
  }
  set yOffset(value: number) {
    this.view.setFloat32(14, value, true);
  }

  toObject(): CompositeGlyphLayerData {
    return {
      sprite: this.sprite,
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      xOffset: this.xOffset,
      yOffset: this.yOffset
    };
  }

  clone(): CompositeGlyphLayer {
    return new CompositeGlyphLayer(this.toObject());
  }
}

/**
 * Rendered project data used by the runtime font generator and preview
 */
export interface ExportProjectData {
  /** Live source revision, excluded from persisted cache keys. */
  sourceRevision?: number;
  runtimeMetrics?: ReadonlyMap<string, { advance: number; xOffset: number; yOffset: number }>;
  /** The shared base-size pairs include manual and source-font contributions. */
  runtimeKerning?: {
    baseSize: number;
    pairs: ReadonlyMap<number, ReadonlyMap<number, number>>;
  };
  name: string;
  outputFont?: { size: number; lineHeight: number; sizeRange?: [number, number] };
  glyphFonts?: Array<{ text: string; size: number; opentype: FontReference | null }>;
  style: {
    font: ExportFontData;
  };
  layout: ExportLayoutData;
  globalAdjustMetric: MetricData;
  glyphList: ExportGlyphData[];
  ui: {
    width: number;
    height: number;
  };
  packCanvases: Array<HTMLCanvasElement | OffscreenCanvas> | null;
}

export interface BitmapFontLevel {
  size: number;
  lineHeight: number;
  file: string;
}

export interface BitmapFontFamily {
  version: 1;
  baseSize: number;
  selection: 'nearest-logarithmic';
  atlas: string;
  levels: BitmapFontLevel[];
}

export type RuntimeLayerKind = 'fill' | 'outline' | 'shadow' | 'innerShadow' | 'image';

export interface RuntimeLayer {
  kind: RuntimeLayerKind;
  x: number;
  y: number;
  width: number;
  height: number;
  xOffset: number;
  yOffset: number;
}

export interface RuntimeGlyphLevel {
  advance: number;
  xOffset: number;
  yOffset: number;
  layers: RuntimeLayer[];
}

export interface RuntimeGlyph {
  codePoint: number;
  binaryId: number;
  levels: RuntimeGlyphLevel[];
  kerning: Array<{ target: number; amount: number }>;
}

export interface RuntimeFont {
  name: string;
  composit: boolean;
  baseSize: number;
  minSize: number;
  maxSize: number;
  lineHeights: number[];
  letterSpacing?: number;
  sideBinaryIds: number[];
  glyphs: RuntimeGlyph[];
}

export interface RuntimeFontBinaries {
  main: Uint8Array;
  sides: Array<{ id: number; data: Uint8Array }>;
}

export interface GlyphGroup {
  pendingApply?: boolean;
  name: string;
  text: string;
  fontSourceIndex: number | null;
  size: number;
  lineHeight: number;
  sharp: number;
  useOwnAtlas: boolean;
}

export interface GlyphPixels {
  pixels: Uint8Array;
  width: number;
  height: number;
}

export /** Four-byte little-endian width/height header followed by RGBA pixels. */
type PackedGlyphPixels = Uint8Array;

export type Color = Uint8Array;

export type Shadow = { blur: number; offsetX: number; offsetY: number; color: Color };

export type Pattern = { scale: number; repetition: 0 | 1 | 2 | 3; raster: PackedGlyphPixels; imageOverlay?: boolean };

export type Gradient = {
  kind: 0 | 1;
  angle: number;
  imageOverlay?: boolean;
  stops: Array<{ offset: number; color: Color }>;
};

export interface GlyphBuildSettings {
  glyphId: number;
  basic: PackedGlyphPixels;
  outline?: {
    width: number;
    color: Color;
    gradient?: Omit<Gradient, 'imageOverlay'>;
    pattern?: Omit<Pattern, 'imageOverlay'>;
  };
  shadow?: Shadow & { baseOnly?: boolean };
  gradient?: Gradient;
  innerShadow?: Shadow & { composed?: boolean };
  pattern?: Pattern;
}

export type GlyphLevelBuildSettings = Omit<GlyphBuildSettings, 'glyphId'> & {
  textStroke?: {
    repairInterior?: boolean;
    fillTrimLeft: number;
    fillTrimTop: number;
    trimOffsetLeft: number;
    trimOffsetTop: number;
    pixels: PackedGlyphPixels;
  };
};

export type CompositeSourceKind = 'text' | 'image' | 'textMask';

export interface TextOutlineRequest {
  width: number;
  height: number;
  strokeWidth: number;
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'miter' | 'round' | 'bevel';
  commands: PathCommand[];
  translateX: number;
  translateY: number;
}

type SourceFont = NonNullable<ExportProjectData['style']['font']['opentype']>;

export interface KerningGroup {
  font: SourceFont;
  text: string;
  size: number;
  variationSettings?: Record<string, number>;
}

export interface AtlasSource {
  pixels: Uint8Array;
  width: number;
  height: number;
}

export interface BakedGlyphAtlas {
  atlas: PackedGlyphPixels;
  placements: Array<{
    glyphId: number;
    x: number;
    y: number;
    xOffset: number;
    yOffset: number;
    width: number;
    height: number;
  }>;
}

export interface BakedGlyphLevelAtlas {
  placementData: Uint8Array;
  atlas: PackedGlyphPixels;
  placements: Array<BakedGlyphAtlas['placements'][number] & { level: number }>;
}

export interface MipImageMetrics {
  width: number;
  height: number;
  trimOffsetLeft: number;
  trimOffsetTop: number;
  source?: { scale: number; padding: number };
}

export type RasterOriginInput =
  | { kind: 'text'; trimLeft: number; trimTop: number; fillLeft: number; fillTop: number }
  | { kind: 'image'; width: number; height: number; displayWidth: number; displayHeight: number; padding: number };

export interface PreviewFrameRequest {
  level: number;
  scale: number;
  drawYOffset: number;
  layout: Pick<Awaited<ReturnType<typeof layoutGlyphPreview>>, 'width' | 'height' | 'xOffset' | 'yOffset' | 'list'>;
}

export interface RuntimeKerningPair {
  first: number;
  target: number;
  amount: number;
}

export type KerningTable = Map<number, Array<{ target: number; amount: number }>>;

export interface TextCell {
  canvasX: number;
  canvasY: number;
  width: number;
  height: number;
  trimOffsetLeft: number;
  trimOffsetTop: number;
}

export interface PackedCompositeQuad {
  effect: CompositeGlyphEffect;
  tint?: number;
  layer: CompositeGlyphLayerData;
}

export type ScalableShadow = { blur: number; offsetX: number; offsetY: number; scaleWithFont?: boolean };

export interface CompositeGlyphFillLayer {
  kind: 'gradient' | 'imageOverlay' | 'pattern';
  index: number;
  tint: number;
  xOffset: number;
  yOffset: number;
  blend: 'source-over';
  intrinsicColor: boolean;
  pixels: PackedGlyphPixels;
}

export interface CompositeGlyphDrawLayer {
  kind: 'outlineShadow' | 'shadow' | 'outline' | 'basic' | 'gradient' | 'imageOverlay' | 'pattern' | 'innerShadow';
  index: number;
  tint: number;
  xOffset: number;
  yOffset: number;
  intrinsicColor: boolean;
  pixels: PackedGlyphPixels;
}

export interface GlyphPreviewDrawCommand {
  kind: 'basic' | 'outline' | 'shadow';
  x: number;
  y: number;
  color: Uint8Array;
  pixels: PackedGlyphPixels;
}

export type AppliedGlyphChange = { glyphId: number; binary: Uint8Array } | { glyphId: number; binary: null };

export interface CompositeBakeLayer {
  pixels: Uint8Array;
  width: number;
  height: number;
  xOffset: number;
  yOffset: number;
  tint?: number;
  sampleShadow?: boolean;
}

export interface CompositeBakeGlyph {
  width: number;
  height: number;
  /** Layers in front-to-back drawing order. */
  layers: readonly CompositeBakeLayer[];
}

export type SpacedGlyph = {
  type?: 'text' | 'image';
  width: number;
  fontWidth: number;
  trimOffsetLeft: number;
  adjustMetric: { xOffset: number };
};
