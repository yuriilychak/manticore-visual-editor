import type {
  CompositeGlyphEffect,
  ExportGlyphData,
  ExportProjectData,
  getRuntimeKerningWithRust,
  KerningGroup,
  sourceKerningRows
} from '@snowb/export-core';
import type {
  createPreviewRenderer,
  ComposeFont,
  getBakedGlyphPreview,
  getTextGlyphBounds,
  layoutGlyphPreview,
  PreviewFrameRequest,
  packBakedGlyphLevels,
  packCompositePage,
  RasterOriginInput
} from '@snowb/export-core/compositor';
import type { GlyphBuildSettings, GlyphLevelBuildSettings } from '@snowb/export-core/glyph-build-request';
import type { GlyphGroup } from '@snowb/export-core/glyphGroups';
import type { AdaptedFont, FontReference, LetterSize, NativeFace, PathCommand } from '@snowb/font-core';
import type { FontRenderConfig, GlyphItem } from '@snowb/font-renderer';
import type { GlyphLayerCache } from '@snowb/project-core';

import type { FillType, GradientType } from './enums';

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
  opentype: FontReference;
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
  marginsApplied: false;
  sprites: import('atlas-output-pipeline').AtlasSprite[];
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

export interface PreviewGeometry {
  levelIndex: number;
  level: ExportProjectData | null;
  sizeRatio: number;
  lineHeight: number;
  drawYOffset: number;
  layerScale: number;
}

export interface PreviewResult {
  level: ExportProjectData;
  text: string;
  scale: number;
  lineHeight: number;
  data: PreviewLayout['data'];
  frame: JobResult<'preview'>;
}

export interface IFontPreview {
  render(
    font: PreviewSource,
    geometry: PreviewGeometry,
    text: string,
    baselineSpan: number,
    signal?: AbortSignal
  ): Promise<PreviewResult>;
  dispose(): void;
}

// Worker jobs and scheduling
export type PreviewUpload = { directory: Uint8Array; pages: Uint8Array[] };

export interface IFontJobs {
  register(input: FontRegistration): Promise<void>;
  measure(chunk: CharacterChunk): Promise<GroupRender>;
  kerning(chunk: KerningChunk): Promise<{ pairs: Awaited<Rows> }>;
  text(chunk: TextChunk): Promise<RecordData[]>;
  image(input: ImageJob): Promise<ImageJobResult>;
  baked(entries: BakedEntries): ReturnType<typeof packBakedGlyphLevels>;
  composite(entries: CompositeEntries): ReturnType<typeof packCompositePage>;
  previewSource(input: PreviewUpload): Promise<void>;
  preview(request: PreviewFrameRequest): ReturnType<Awaited<ReturnType<typeof createPreviewRenderer>>['render']>;
}

export type JobKind = keyof IFontJobs;

export type JobInput<K extends JobKind> = Parameters<IFontJobs[K]>[0];

export type JobResult<K extends JobKind> = Awaited<ReturnType<IFontJobs[K]>>;

export type FontJob = { [K in JobKind]: { kind: K; input: JobInput<K> } }[JobKind];

export type FontJobHandlers = { [K in JobKind]: (input: JobInput<K>) => ReturnType<IFontJobs[K]> };

export interface IFontWorkerPool {
  register(bytes: ArrayBuffer, family: string): Promise<number>;
  run<K extends Exclude<JobKind, 'register'>>(kind: K, input: JobInput<K>, signal?: AbortSignal): Promise<JobResult<K>>;
  close(error?: Error): void;
}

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
}

export type ParsedFont = { bytes: ArrayBuffer; font: AdaptedFont };

export type FontRegistration = { id: number; bytes: ArrayBuffer; family: string };

export type KerningChunk = Omit<KerningGroup, 'font'> & { id: number; start: number; end: number };

export type ChunkFont = Omit<FontRenderConfig, 'fonts'> & {
  fonts: { id: number; variationAxes?: { tag: string; defaultValue: number }[] }[];
};

export type CharacterRange = { letters: string[]; start: number; end: number };

export type NativeGlyph = LetterSize & { alpha?: Uint8Array; commands?: PathCommand[] };

export interface NativeFonts {
  compose: ComposeFont;
  open(bytes: Uint8Array, fallback?: string): Promise<NativeFace>;
  validate(bytes: Uint8Array): Promise<void>;
  raster(job: {
    fonts: number[];
    letters: string[];
    size: number;
    sharp: number;
    axes?: Record<string, number>;
    masks: boolean;
    outline: boolean;
  }): Promise<(NativeGlyph | null)[]>;
  pairs(job: {
    font: number;
    text: string;
    size: number;
    axes?: Record<string, number>;
    start: number;
    end: number;
  }): Rows;
  close(): Promise<void>;
}

export interface CharacterChunk extends CharacterRange {
  native?: (NativeGlyph | null)[];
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

export type KerningSource = Pick<FontResource, 'font' | 'family'> & Partial<Pick<FontResource, 'opentype'>>;

export type Rows = Promise<ReturnType<typeof sourceKerningRows>>;

// Rendering and cache entries
export type GroupRender = Map<string, GlyphItem>;

export type JoinedGlyph = { letter: string; records: Uint8Array[]; binary: Uint8Array };

export type CachedGroupRender = { letters: string; render: GroupRender };

export interface Resources {
  compose?: ComposeFont;
  pool: IFontWorkerPool;
  capacity: number;
  measure(
    groups: GlyphGroup[],
    text: string,
    fontFor: (group?: GlyphGroup) => FontRenderConfig,
    scale: number,
    signal?: AbortSignal,
    changedGroups?: ReadonlySet<string>
  ): Promise<{ glyphs: GroupRender }>;
  renderImage: IImageGlyphRenderer['render'];
  imagePreview: IImageGlyphCache['getPreview'];
  patternRaster: IPatternRaster;
  getPatternImage(target: 'fill' | 'stroke'): HTMLImageElement | null;
  sourcePairs(source: KerningSource, group: Omit<KerningGroup, 'font'>): Rows;
  pages: IPageCache;
  joined: WeakMap<Uint8Array, JoinedGlyph>;
  prepareFont(config: FontRenderConfig): Promise<ChunkFont>;
  characterChunks(letters: string[], size: number): CharacterRange[];
  textRecords: IGlyphReuse<RecordData>;
}

export interface IGlyphReuse<T> {
  render(
    chunks: CharacterRange[],
    style: GlyphCacheStyle,
    run: (chunk: CharacterRange) => Promise<Map<string, T>>
  ): Promise<Map<string, T>>;
  clear(): void;
}

export interface IPatternRaster {
  settings(
    pattern: HTMLImageElement | ImageBitmap | null,
    scale: number,
    repetition: string
  ): NonNullable<GlyphBuildSettings['pattern']>;
}

export type GlyphCacheStyle = Omit<JobInput<'text'>, 'letters' | 'start' | 'end' | 'settings'> & {
  settings?: JobInput<'text'>['settings'];
};

export type Metrics = GlyphItem;

export interface RecordData {
  letter: string;
  binary: Uint8Array;
  bounds: Awaited<ReturnType<typeof getTextGlyphBounds>> | undefined;
  fillLeft: number;
  fillTop: number;
}

export type Cell<T> = { value: T | undefined };

export type PatternImages = { fill: ImageBitmap | null; stroke: ImageBitmap | null };

export type ImageJobResult = Awaited<ReturnType<typeof getBakedGlyphPreview>> & {
  width: number;
  height: number;
  padding: number;
  binary: Uint8Array;
};

export interface RenderedImage {
  canvas: OffscreenCanvas;
  padding: number;
  binary: Uint8Array;
}

export interface IImageGlyphRenderer {
  render(
    raw: CanvasSource,
    flags: number,
    style: StyleData,
    scale?: number,
    patterns?: PatternImages
  ): Promise<RenderedImage>;
}

export interface IImageGlyphCache {
  getPreview(raw: CanvasSource, flags: number, style: StyleData, scale?: number): Promise<RenderedImage>;
}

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

export interface PackedBakedPage {
  canvas: CanvasSource;
  pixels: Uint8Array;
  placements: NonNullable<JobResult<'baked'>>['placements'];
}

export interface PackedCompositePage extends Pick<JobResult<'composite'>, 'glyphs' | 'nextSprite' | 'pixels'> {
  canvas: CanvasSource;
}

export interface IPageCache {
  pagePlacements(canvas: CanvasSource): Uint8Array;
  bakedPage(entries: BakedEntries, previous?: CanvasSource): Promise<PackedBakedPage>;
  compositePage(entries: CompositeEntries, previous?: CanvasSource): Promise<PackedCompositePage>;
}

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
      placements: PackedBakedPage['placements'];
    }
  | {
      mode: 'composite';
      entries: CompositeEntries;
      glyphs: PackedCompositePage['glyphs'];
      nextSprite: number;
    }
);

export type CachedPage = PageData & { pixels: Uint8Array };

// Font families
export interface AtlasData {
  atlas: CanvasSource;
  atlases: CanvasSource[];
  atlasNames: string[];
  atlasPixels: Uint8Array[];
  levels: ExportProjectData[];
  tints: Tints;
}

export interface AtlasBuild extends AtlasData {
  imagePreviews: Map<string, Uint8Array>[];
  textPreviews: Map<string, Uint8Array>[];
}

export interface ICompositeAtlasBuilder {
  build(inputs: ExportProjectData[], baseSize: number, baked?: boolean, reuse?: AtlasReuse): Promise<AtlasBuild>;
}

export interface GeneratedFamily extends AtlasData {
  imageBinaries: Array<[string, Uint8Array]>;
  textBinaries: Array<[string, Uint8Array]>;
}

export type Build = GeneratedFamily | Awaited<ReturnType<GlyphLayerCache['restore']>>;

export interface IFontFamilyBuilder {
  build(restored: GlyphLayerCache | null, reuse?: AtlasReuse): Promise<Build>;
}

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
