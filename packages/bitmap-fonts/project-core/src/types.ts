import type {
  CompositeGlyphEffect,
  CompositeGlyphLayerData,
  ExportGlyphData,
  ExportProjectData
} from '@snowb/export-core';
import type { encodeKerningDirectory } from '@snowb/export-core/compositor-wasm';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';

// Stored bitmap font project data, independent of its file encoding.
export interface IMetric {
  xAdvance?: number | null;
  xOffset?: number | null;
  yOffset?: number | null;
}

export interface IGradientColor {
  id?: number | null;
  offset?: number | null;
  color?: string | null;
}

export interface IGradient {
  type?: number | null;
  angle?: number | null;
  palette?: IGradientColor[] | null;
}

export interface IPatternTexture {
  buffer?: Uint8Array | ArrayBuffer | null;
  scale?: number | null;
  repetition?: string | null;
}

export interface IFill {
  type?: number | null;
  color?: string | null;
  gradient?: IGradient | null;
  patternTexture?: IPatternTexture | null;
  width?: number | null;
  lineCap?: string | null;
  lineJoin?: string | null;
  strokeType?: number | null;
}

export interface IFontResource {
  font?: Uint8Array | ArrayBuffer | null;
}

export interface IFont {
  fonts?: IFontResource[] | null;
  size?: number | null;
  lineHeight?: number | null;
  sharp?: number | null;
  variationSettings?: Record<string, number> | null;
}

export interface IGlyphFont {
  letter?: string | null;
  adjustMetric?: IMetric | null;
  kerning?: Record<string, number> | null;
  page?: number | null;
}

export interface IGlyphImage extends IGlyphFont {
  buffer?: Uint8Array | ArrayBuffer | null;
  fileName?: string | null;
  fileType?: string | null;
  selected?: boolean | null;
  scale?: number | null;
  effectFlags?: number | null;
}

export interface ILayout {
  padding?: number | null;
  spacing?: number | null;
  width?: number | null;
  height?: number | null;
  auto?: boolean | null;
  fixedSize?: boolean | null;
  page?: number | null;
  orderedGrid?: boolean | null;
  columns?: number | null;
  noTrim?: boolean | null;
}

export interface IShadow {
  color?: string | null;
  blur?: number | null;
  offsetX?: number | null;
  offsetY?: number | null;
}

export interface IRender {
  mode?: number | null;
  distanceRange?: number | null;
  sdfChannel?: number | null;
  angleThreshold?: number | null;
  overlapSupport?: boolean | null;
  edgeColoringSeed?: number | null;
  scanlinePass?: boolean | null;
  fillRule?: number | null;
  coloringStrategy?: number | null;
  errorCorrection?: number | null;
}

export interface IStyle {
  font?: IFont | null;
  fill?: IFill | null;
  useStroke?: boolean | null;
  stroke?: IFill | null;
  useShadow?: boolean | null;
  shadow?: IShadow | null;
  bgColor?: string | null;
  render?: IRender | null;
  useInnerShadow?: boolean | null;
  innerShadow?: IShadow | null;
}

export interface IUi {
  previewText?: string | null;
}

export interface IExtensions {
  glyphLayerCache?: StoredGlyphLayerCache | null;
  outputFontSize?: number | null;
  outputLineHeight?: number | null;
  minFontSize?: number | null;
  maxFontSize?: number | null;
  glyphGroups?: string | null;
  scaleStrokeWithFont?: boolean | null;
  scaleShadowWithFont?: boolean | null;
  scaleInnerShadowWithFont?: boolean | null;
}

export interface IProject {
  id?: number | null;
  name?: string | null;
  text?: string | null;
  glyphs?: Record<string, IGlyphFont> | null;
  glyphImages?: IGlyphImage[] | null;
  style?: IStyle | null;
  layout?: ILayout | null;
  globalAdjustMetric?: IMetric | null;
  ui?: IUi | null;
  extensions?: IExtensions | null;
}

type CanvasSource = HTMLCanvasElement | OffscreenCanvas;

export type StoredEffect = [CompositeGlyphEffect, CompositeGlyphLayerData[]];

interface StoredGlyph extends Omit<ExportGlyphData, 'effects'> {
  effects: StoredEffect[];
}

export interface StoredLevel {
  size: number;
  lineHeight: number;
  fontSize: number;
  fontTop: number;
  fontAlphabetic: number;
  glyphFontSizes: number[];
  layout: ExportProjectData['layout'];
  globalAdjustMetric: ExportProjectData['globalAdjustMetric'];
  glyphs: StoredGlyph[];
}

export type AtlasRestoreMode = 'edit' | 'generation';

export interface AtlasKeyInputs {
  baked: boolean;
  groups: GlyphGroup[];
  outputFont: ExportProjectData['outputFont'];
  layout: ExportProjectData['layout'];
  globalAdjustMetric: ExportProjectData['globalAdjustMetric'];
  glyphs: ExportGlyphData[];
  font: Pick<ExportProjectData['style']['font'], 'size' | 'top' | 'alphabetic'>;
}

export interface StoredGlyphLayerCache {
  version: 3;
  fontBinary?: Uint8Array;
  kerningBinary?: Uint8Array;
  metricBinary?: Uint8Array;
  imageBinaries?: Array<[string, Uint8Array]>;
  textBinaries?: Array<[string, Uint8Array]>;
  sizes: number[];
  levels: StoredLevel[];
  tints: Array<[CompositeGlyphEffect, Array<[number, number]>]>;
  packed?: {
    filledImageStrokes?: boolean;
    directory?: Uint8Array;
    key: number;
    placementKey: number;
    names: string[];
    pages: Array<{ width: number; height: number; pixels: Uint8Array }>;
  };
}

export interface PackedFamily {
  previewDirectory?: Uint8Array;
  levels: ExportProjectData[];
  tints: Map<CompositeGlyphEffect, Map<number, number>>;
}

export interface PackedAtlasFamily {
  atlases: CanvasSource[];
  atlasNames: string[];
  atlasPixels: Uint8Array[];
  previewDirectory: Uint8Array;
  metricBinary?: Uint8Array;
  kerningBinary?: Uint8Array;
  levels?: ExportProjectData[];
  kerningByFirst?: Parameters<typeof encodeKerningDirectory>[0];
  imageBinaries?: Array<[string, Uint8Array]>;
  textBinaries?: Array<[string, Uint8Array]>;
}
