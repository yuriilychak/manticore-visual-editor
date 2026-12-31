import type { AdaptedFont, PathCommand } from '@snowb/font-core';

import type { layoutGlyphPreview } from './compositorWasm';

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
  opentype: AdaptedFont | null;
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
  glyphFonts?: Array<{ text: string; size: number; opentype: AdaptedFont | null }>;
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

export interface CompositorExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  alloc: (length: number) => number;
  dealloc: (pointer: number, length: number) => void;
  select_font_mip: (packed: bigint, requested: number) => number;
  font_mip_sizes: (base: number, min: number, max: number) => bigint;
  scale_effects_packed: (pointer: number, length: number, ratio: number, flags: number) => number;
  scale_mip_packed: (pointer: number, length: number, base: number, size: number, images: number) => number;
  raster_origins_packed: (pointer: number, length: number, baked: number) => number;
  calculate_runtime_metrics_packed: (
    inputPointer: number,
    inputLength: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  combine_runtime_kerning_packed: CompositorExports['calculate_runtime_metrics_packed'];
  source_kerning_packed: CompositorExports['calculate_runtime_metrics_packed'];
  write_runtime_font_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  join_preview_levels_packed: CompositorExports['write_runtime_font_packed'];
  assemble_atlas_directory_packed: CompositorExports['write_runtime_font_packed'];
  pack_composite_page_packed: CompositorExports['write_runtime_font_packed'];
  build_editor_font_packed: CompositorExports['write_runtime_font_packed'];
  apply_sprite_margins: (page: number, length: number, records: number, recordsLength: number) => number;
  premultiply_atlas_rgba: (pointer: number, length: number) => number;
  encode_atlas_png_packed: CompositorExports['write_runtime_font_packed'];
  render_preview_packed: (
    directory: number,
    directoryLength: number,
    pixels: number,
    pixelsLength: number,
    request: number,
    requestLength: number,
    output: number,
    outputLength: number
  ) => number;
  layout_preview_packed: CompositorExports['write_runtime_font_packed'];
  bake_composite_glyphs_packed: CompositorExports['write_runtime_font_packed'];
  text_glyph_bounds: (
    input: number,
    length: number,
    left: number,
    top: number,
    output: number,
    capacity: number
  ) => number;
  image_glyph_bounds: (
    width: number,
    height: number,
    stroke: number,
    blur: number,
    x: number,
    y: number,
    output: number,
    length: number
  ) => number;
  scale_image_raster_packed: (
    inputPointer: number,
    inputLength: number,
    factor: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  create_basic_glyph_binary_packed: (
    inputPointer: number,
    inputLength: number,
    glyphId: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  extract_text_grid_packed: CompositorExports['write_runtime_font_packed'];
  build_glyph_binary_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  validate_kerning_directory_packed: (pointer: number, length: number, base: number) => number;
  validate_metric_directory_packed: (pointer: number, length: number) => number;
  validate_atlas_directory_packed: (pointer: number, length: number) => number;
  validate_glyph_binary_packed: (
    inputPointer: number,
    inputLength: number,
    glyphId: number,
    levels: number,
    source: number
  ) => number;
  extract_baked_glyph_packed: (
    inputPointer: number,
    inputLength: number,
    level: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  extract_composite_layer_packed: (
    inputPointer: number,
    inputLength: number,
    level: number,
    kind: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  extract_composite_effect_descriptor_packed: CompositorExports['extract_composite_layer_packed'];
  rasterize_text_outline_packed: CompositorExports['write_runtime_font_packed'];
  rasterize_text_outline_auto_packed: CompositorExports['write_runtime_font_packed'];
  extract_composite_gradient_layer_packed: (
    inputPointer: number,
    inputLength: number,
    level: number,
    index: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  extract_composite_gradient_layers_packed: CompositorExports['extract_baked_glyph_packed'];
  extract_composite_fill_layers_packed: CompositorExports['extract_baked_glyph_packed'];
  extract_composite_draw_layers_packed: CompositorExports['extract_baked_glyph_packed'];
  extract_preview_draw_list_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  apply_glyph_changes_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  pack_baked_glyph_levels_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  pack_baked_glyphs_packed: CompositorExports['pack_baked_glyph_levels_packed'];
  outline_rgba_packed: (
    inputPointer: number,
    inputLength: number,
    width: number,
    height: number,
    outlineWidth: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  blur_rgba_packed: CompositorExports['outline_rgba_packed'];
  blur_composite_mask_packed: CompositorExports['outline_rgba_packed'];
  inner_shadow_rgba_packed: (
    inputPointer: number,
    inputLength: number,
    width: number,
    height: number,
    blur: number,
    offsetX: number,
    offsetY: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  apply_inner_shadow_rgba_packed: (
    inputPointer: number,
    inputLength: number,
    width: number,
    height: number,
    blur: number,
    offsetX: number,
    offsetY: number,
    color: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  fill_pattern_rgba_packed: (
    maskPointer: number,
    maskLength: number,
    width: number,
    height: number,
    patternPointer: number,
    patternLength: number,
    patternWidth: number,
    patternHeight: number,
    scale: number,
    repetition: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  gradient_rgba_packed: (
    inputPointer: number,
    inputLength: number,
    width: number,
    height: number,
    kind: number,
    angle: number,
    offsetsPointer: number,
    offsetsLength: number,
    index: number,
    outputPointer: number,
    outputLength: number
  ) => number;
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
