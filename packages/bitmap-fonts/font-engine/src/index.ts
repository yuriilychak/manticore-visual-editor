import { FontCache } from '@snowb/browser-core';
import { getFontMipPlan, getFontMipSizes, measureBaseImages } from '@snowb/export-core/compositor-wasm';
import { FontSourceBuilder } from '@snowb/font-core';
import { glyphLayerCache, type IProject, projectCodec } from '@snowb/project-core';

import { FontPreview } from './preview';
import { FontResources } from './resources';
import { exportRuntime } from './runtime';
import { SharedFontFamily } from './sharedFontFamily';
import type { AtlasReuse, GenerationInput, Operation, Resources } from './types';

export { FillType, GradientType, ImageEffectFlag } from './enums';
export { writeRuntimeFamily } from './runtime';
export { previewGeometry, scaleGlyphEffectStyle } from './utils';
export type {
  AtlasReuse,
  CanvasSource,
  FillData,
  FillRenderConfig,
  FontData,
  FontResource,
  GenerationInput,
  GlyphRegion,
  GlyphRenderConfig,
  GradientColor,
  GradientData,
  GradientPaletteItem,
  ImageSource,
  MetricData,
  Operation,
  PatternTextureData,
  PreviewResult,
  PreviewSource,
  Repetition,
  RuntimeFile,
  RuntimeOutput,
  RuntimePage,
  ShadowData,
  StrokeData,
  StrokeRenderConfig,
  StyleData,
  VariationAxis,
  VariationInstance
} from './types';

function initializeSession(patterns: Resources['getPatternImage']) {
  const resources = new FontResources(patterns);
  return { resources, families: new SharedFontFamily(resources), preview: new FontPreview(resources.pool) };
}

export class BitmapFontEngine {
  readonly #faces = new FontCache();
  readonly #patterns: Resources['getPatternImage'];
  #session?: ReturnType<typeof initializeSession>;
  readonly #lifetime = new AbortController();

  constructor(patterns: Resources['getPatternImage'] = () => null) {
    this.#patterns = patterns;
  }

  initialize() {
    this.#lifetime.signal.throwIfAborted();
    this.#session ??= initializeSession(this.#patterns);
  }

  #requireSession() {
    this.#lifetime.signal.throwIfAborted();
    if (!this.#session) throw new Error('Font engine is not initialized');
    return this.#session;
  }

  readonly fonts = {
    load: async (source: ArrayBuffer | ArrayBufferView, index?: number, fallback?: string) => {
      this.#requireSession();
      const parsed = new FontSourceBuilder(source, fallback).build();
      const family = index === undefined ? parsed.family : `${parsed.family} [asset ${index}]`;
      await this.#faces.load(family, parsed.font, !!parsed.variationAxes);
      this.#lifetime.signal.throwIfAborted();
      return { ...parsed, family };
    }
  };
  readonly project = {
    open: (bytes: ArrayBuffer) => {
      this.#requireSession();
      return projectCodec.decode(bytes);
    },
    save: async (project: IProject, input: GenerationInput) => {
      const family = await this.generate(input);
      const snapshot = glyphLayerCache.capture(family, input.sizes);
      await snapshot.capturePackedAtlas(family, input.project, input.groups, !input.output.composit);
      this.#lifetime.signal.throwIfAborted();
      return projectCodec.encode({ ...project, extensions: { ...project.extensions, glyphLayerCache: snapshot.data } });
    }
  };
  get preview() {
    return this.#requireSession().preview;
  }

  get measure() {
    return this.#requireSession().resources.measure;
  }

  get imagePreview() {
    return this.#requireSession().resources.imagePreview;
  }

  get renderImage() {
    return this.#requireSession().resources.renderImage;
  }

  get sourcePairs() {
    return this.#requireSession().resources.sourcePairs;
  }

  get restore() {
    return this.#requireSession().families.restore;
  }

  get currentFamily() {
    return this.#requireSession().families.currentFamily;
  }

  get reset() {
    return this.#requireSession().families.reset;
  }

  readonly measureBaseImages = measureBaseImages;
  readonly mipPlan = getFontMipPlan;
  readonly mipSizes = getFontMipSizes;
  async generate(input: GenerationInput, reuse?: AtlasReuse, options: Operation = {}) {
    options.signal?.throwIfAborted();
    const family = await this.#requireSession().families.generate(input, reuse, options);
    options.signal?.throwIfAborted();
    this.#lifetime.signal.throwIfAborted();
    return family;
  }

  async exportRuntime(input: GenerationInput, options: Operation = {}) {
    const output = await exportRuntime(input, this.#requireSession().families, options);
    this.#lifetime.signal.throwIfAborted();
    return output;
  }

  dispose() {
    if (this.#lifetime.signal.aborted) return;
    this.#lifetime.abort();
    this.#session?.preview.dispose();
    this.#session?.families.reset();
    this.#session?.resources.pool.close();
    this.#session = undefined;
    this.#faces.clear();
  }
}
