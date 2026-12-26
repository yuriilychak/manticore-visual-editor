import type {
  CompositeGlyphEffect,
  ExportGlyphData,
  ExportProjectData,
  getRuntimeKerningWithRust,
  KerningGroup,
  sourceKerningRows
} from '@snowb/export-core';
import type {
  layoutGlyphPreview,
  packBakedGlyphLevels,
  packCompositePage,
  RasterOriginInput
} from '@snowb/export-core/compositor-wasm';
import type { GlyphBuildSettings, GlyphLevelBuildSettings } from '@snowb/export-core/glyph-build-request';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { AdaptedFont } from '@snowb/font-core';
import type { FontRenderConfig, GlyphItem } from '@snowb/font-renderer';

import type { PageCache } from './atlasPageCache';
import type { CompositeAtlasBuilder } from './CompositeAtlasBuilder';
import type { FontFamilyBuilder } from './FontFamilyBuilder';
import type { handlers } from './fontJobs';
import type { createImageRenderer } from './imageGlyphEffects';
import type { createPreview } from './preview';
import type { createResources } from './resources';
import type { FillType, GradientType } from './style';

// Font styles and variations
export interface GradientColor {
  offset: number;
  color: string;
}

export interface GradientPaletteItem extends GradientColor {
  id: number;
}

export type Repetition = 'repeat' | 'repeat-x' | 'repeat-y' | 'no-repeat';

export interface PatternTextureData {
  scale: number;
  buffer: ArrayBuffer;
  src: string;
  repetition: Repetition;
}

export interface GradientData {
  type: GradientType;
  angle: number;
  palette: GradientPaletteItem[];
}

/** Full fill data for store/persistence */
export interface FillData {
  type: FillType;
  color: string;
  gradient: GradientData;
  patternTexture: PatternTextureData;
}

/** Full stroke data including storage fields */
export interface StrokeData extends FillData {
  width: number;
  scaleWithFont: boolean;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  strokeType: 0;
}

export interface ShadowData {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  scaleWithFont: boolean;
}

export interface MetricData {
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}

/**
 * Variable font (fvar) type definitions
 *
 * Used for OpenType variable font axis selection and named instances.
 */
export interface VariationAxis {
  tag: string; // 'wght', 'wdth', 'ital', etc.
  name: string; // 'Weight', 'Width', etc.
  minValue: number;
  defaultValue: number;
  maxValue: number;
}

export interface VariationInstance {
  name: string; // 'Bold', 'Light', etc.
  coordinates: Record<string, number>; // { wght: 700 }
}

// Engine inputs and outputs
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

export interface AtlasReuse {
  atlases: CanvasSource[];
  pages: ReadonlySet<number>;
}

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

export interface PreviewSource {
  previewDirectory: Uint8Array;
  atlasPixels: Uint8Array[];
  levels: ExportProjectData[];
  sizes: number[];
  selectIndex: (size: number) => number;
}

export type PreviewOutput = { size: number; lineHeight: number };

export type PreviewLayout = {
  level: ExportProjectData;
  text: string;
  layerScale: number;
  lineHeight: number;
  span: number;
  data: Awaited<ReturnType<typeof layoutGlyphPreview>>;
};

export type PreviewResult = Awaited<ReturnType<ReturnType<typeof createPreview>['render']>>;

// Worker jobs and scheduling
export type PreviewUpload = { directory: Uint8Array; pages: Uint8Array[] };

export type JobKind = keyof typeof handlers;

export type JobInput<K extends JobKind> = Parameters<(typeof handlers)[K]>[0];

export type JobResult<K extends JobKind> = Awaited<ReturnType<(typeof handlers)[K]>>;

export type FontJob = { [K in JobKind]: { kind: K; input: JobInput<K> } }[JobKind];

export interface Task {
  kind: JobKind;
  input: unknown;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  cleanup?: () => void;
}

export interface Slot {
  worker: Worker;
  running?: Task;
  registered: number;
  initialized: boolean;
}

export type ParsedFont = { bytes: ArrayBuffer; font: AdaptedFont };

export type FontRegistration = { id: number; bytes: ArrayBuffer; family: string };

export type KerningChunk = Omit<KerningGroup, 'font'> & { id: number; start: number; end: number };

export type ChunkFont = Omit<FontRenderConfig, 'fonts'> & {
  fonts: { id: number; variationAxes?: { tag: string; defaultValue: number }[] }[];
};

export type CharacterRange = { letters: string[]; start: number; end: number };

export interface CharacterChunk extends CharacterRange {
  font: ChunkFont;
}

export type Stroke = Pick<StrokeRenderConfig, 'strokeType' | 'width' | 'lineCap' | 'lineJoin'>;

export type TextOutlineConfig = { font: FontRenderConfig; stroke?: Stroke };

export type ImageJob = {
  source: Uint8Array;
  scale: number;
  settings: Omit<GlyphBuildSettings, 'basic'>;
};

export type TextChunk = CharacterChunk & {
  stroke?: Stroke;
  settings: Omit<GlyphLevelBuildSettings, 'basic' | 'textStroke'>;
};

export type KerningSource = Pick<FontResource, 'font' | 'family'>;

export type Rows = Promise<ReturnType<typeof sourceKerningRows>>;

// Rendering and cache entries
export type GroupRender = JobResult<'measure'>;

export type JoinedGlyph = { letter: string; records: Uint8Array[]; binary: Uint8Array };

export type CachedGroupRender = { letters: string; render: GroupRender };

export type Resources = ReturnType<typeof createResources>;

export type GlyphCacheStyle = Omit<JobInput<'text'>, 'letters' | 'start' | 'end' | 'settings'> & {
  settings?: JobInput<'text'>['settings'];
};

export type Metrics = JobResult<'measure'> extends Map<string, infer T> ? T : never;

export type RecordData = JobResult<'text'>[number];

export type Cell<T> = { value: T | undefined };

export type PatternImages = { fill: ImageBitmap | null; stroke: ImageBitmap | null };

export type RenderedImage = Awaited<ReturnType<ReturnType<typeof createImageRenderer>>>;

export interface CacheEntry {
  task: Promise<RenderedImage>;
  bytes: number;
}

export interface ImageMipSource {
  canvas: CanvasSource;
  padding: number;
}

// Atlas packing and page reuse
export interface BakedPage {
  entries: BakedEntries;
  keyed: Map<number, { glyph: number; width: number; height: number }>;
}

export type PackedBakedPage = Awaited<ReturnType<PageCache['bakedPage']>>;

export interface GlyphPosition {
  x: number;
  y: number;
  page: number;
}

/** Coordinates address the baked source crop supplied by Rust. */
export interface RetainedPreview {
  binary: Uint8Array;
  x: number;
  y: number;
}

export type AtlasInput = Pick<GenerationInput, 'groups' | 'images' | 'renderConfig' | 'style'>;

export type Effects = NonNullable<ExportGlyphData['effects']>;

export type Tints = Map<CompositeGlyphEffect, Map<number, number>>;

export type PageEntry = { preview: RetainedPreview; effects: Effects };

export type Raster = { binary: Uint8Array; origin: RasterOriginInput };

export type PendingRaster = Raster & { index: number };

export interface LevelPreviews {
  images: Map<string, Uint8Array>;
  text: Map<string, Uint8Array>;
  positioned: Map<number, RetainedPreview>;
}

export type BakedEntries = Parameters<typeof packBakedGlyphLevels>[0];

export type CompositeEntries = Parameters<typeof packCompositePage>[0];

export type PageData = { placementData: Uint8Array } & (
  | {
      mode: 'baked';
      entries: BakedEntries;
      placements: NonNullable<Awaited<ReturnType<typeof packBakedGlyphLevels>>>['placements'];
    }
  | {
      mode: 'composite';
      entries: CompositeEntries;
      glyphs: Awaited<ReturnType<typeof packCompositePage>>['glyphs'];
      nextSprite: number;
    }
);

export type CachedPage = PageData & { pixels: Uint8Array; finished: boolean };

// Font families
export type AtlasBuild = Awaited<ReturnType<CompositeAtlasBuilder['build']>>;

export type Build = Awaited<ReturnType<FontFamilyBuilder['build']>>;

export type PreviewBuild = Build & { previewDirectory: Uint8Array };

export type FontFamily = Build & {
  metricBinary: Uint8Array;
  kerningBinary: Uint8Array;
  previewDirectory: Uint8Array;
  kerningByFirst: Awaited<ReturnType<typeof getRuntimeKerningWithRust>>;
};

export interface Snapshot {
  key: string;
  sources: CanvasSource[];
  result: Promise<FontFamily>;
}
