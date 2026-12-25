import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { AdaptedFont } from '@snowb/font-core';
import type { FontRenderConfig, GlyphItem } from '@snowb/font-renderer';

import type { FillData, StrokeData, ShadowData } from './style';
import type { VariationAxis, VariationInstance } from './variableFont';

export interface GlyphRegion {
  cells: GlyphItem[];
  x: number;
  y: number;
  right: number;
  bottom: number;
}

export interface FillRenderConfig {
  type: number;
  color: string;
  gradient: { type: number; angle: number; palette: Array<{ offset: number; color: string }> };
  patternTexture: { repetition: string; scale: number };
  patternImage?: HTMLImageElement | null;
}

export interface StrokeRenderConfig extends FillRenderConfig {
  width: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  strokeType: 0 | 1 | 2;
}

export interface GlyphRenderConfig {
  font: FontRenderConfig;
  fill: FillRenderConfig;
  stroke?: StrokeRenderConfig;
  shadow?: Omit<ShadowData, 'scaleWithFont'>;
  innerShadow?: Omit<ShadowData, 'scaleWithFont'>;
}

export interface FontResource {
  font: ArrayBuffer;
  family: string;
  sourceName?: string;
  sourceIndex?: number;
  opentype: AdaptedFont;
  variationAxes?: VariationAxis[];
  variationInstances?: VariationInstance[];
}

export interface FontData {
  fonts: FontResource[];
  size: number;
  lineHeight: number;
  middle: number;
  hanging: number;
  top: number;
  alphabetic: number;
  ideographic: number;
  bottom: number;
  sharp: number;
  variationSettings: Record<string, number>;
}

export interface StyleData {
  font: FontData;
  fill: FillData;
  useStroke: boolean;
  stroke: StrokeData;
  useShadow: boolean;
  shadow: ShadowData;
  useInnerShadow: boolean;
  innerShadow: ShadowData;
}

export type CanvasSource = OffscreenCanvas | HTMLCanvasElement;
export interface ImageSource {
  letter: string;
  rawSource: CanvasSource | null;
  effectFlags: number;
  scale: number;
  width: number;
  height: number;
  naturalTrimOffsetLeft: number;
  naturalTrimOffsetTop: number;
  trimOffsetLeft: number;
  trimOffsetTop: number;
}
export interface GenerationInput {
  project: ExportProjectData;
  groups: GlyphGroup[];
  sizes: number[];
  projectId: number;
  output: { size: number; lineHeight: number; sizeRange: [number, number]; composit: boolean };
  style: StyleData;
  images: readonly ImageSource[];
  renderConfig: (group: GlyphGroup | undefined, scale: number, style: StyleData) => GlyphRenderConfig;
  measure: (scale: number) => Promise<{
    glyphs: ReadonlyMap<
      string,
      { width: number; height: number; fontWidth: number; trimOffsetLeft: number; trimOffsetTop: number }
    >;
  }>;
}
export interface Operation {
  signal?: AbortSignal;
  onProgress?: (stage: string, done: number, total: number) => void;
}
export interface RuntimeFile {
  name: string;
  data: Uint8Array;
}
export interface RuntimePage {
  name: string;
  width: number;
  height: number;
  pixels: Uint8Array;
  marginsApplied: true;
}
export interface RuntimeOutput {
  files: RuntimeFile[];
  pages: RuntimePage[];
}
