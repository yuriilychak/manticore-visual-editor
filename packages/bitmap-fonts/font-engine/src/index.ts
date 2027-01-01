import { getFontMipPlan, getFontMipSizes, measureBaseImages } from '@snowb/export-core/compositor';
import { glyphLayerCache, type IProject, projectCodec } from '@snowb/project-core';

import { FontPreview } from './preview';
import { FontResources } from './resources';
import { exportRuntime } from './runtime';
import { SharedFontFamily } from './sharedFontFamily';
import type { AtlasReuse, GenerationInput, NativeFonts, Operation, Resources } from './types';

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
  NativeFonts,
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

function initializeSession(patterns: Resources['getPatternImage'], native?: NativeFonts) {
  const resources = new FontResources(patterns, native);
  return {
    resources,
    families: new SharedFontFamily(resources),
    preview: new FontPreview(resources.pool, resources.compose)
  };
}

export class BitmapFontEngine {
  readonly #patterns: Resources['getPatternImage'];
  #session?: ReturnType<typeof initializeSession>;
  readonly #lifetime = new AbortController();

  readonly #native?: NativeFonts;

  constructor(patterns: Resources['getPatternImage'] = () => null, native?: NativeFonts) {
    this.#native = native;
    this.#patterns = patterns;
  }

  initialize() {
    this.#lifetime.signal.throwIfAborted();
    this.#session ??= initializeSession(this.#patterns, this.#native);
  }

  #requireSession() {
    this.#lifetime.signal.throwIfAborted();
    if (!this.#session) throw new Error('Font engine is not initialized');
    return this.#session;
  }

  readonly fonts = {
    load: async (source: ArrayBuffer | ArrayBufferView, index?: number, fallback?: string) => {
      this.#requireSession();
      if (this.#native) {
        const bytes =
          source instanceof ArrayBuffer
            ? new Uint8Array(source)
            : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
        const opentype = await this.#native.open(bytes, fallback);
        this.#lifetime.signal.throwIfAborted();
        const { family, variationAxes, variationInstances } = opentype;
        return {
          font: bytes.slice().buffer,
          family: index === undefined ? family : `${family} [asset ${index}]`,
          opentype,
          variationAxes: variationAxes.length ? variationAxes : undefined,
          variationInstances: variationInstances.length ? variationInstances : undefined,
          defaultVariationSettings: Object.fromEntries(variationAxes.map((axis) => [axis.tag, axis.defaultValue]))
        };
      }
      throw new Error('A native font worker is required for imported fonts');
    }
  };
  readonly project = {
    open: (bytes: ArrayBuffer) => {
      this.#requireSession();
      return projectCodec.open(bytes, this.#native?.compose);
    },
    save: async (project: IProject, input: GenerationInput) => {
      const family = await this.generate(input);
      const snapshot = glyphLayerCache.capture(family, input.sizes, this.#native?.compose);
      // Packed pages are immutable and this temporary cache never escapes.
      // The codec writes each borrowed page into the owned MBFP buffer once.
      await snapshot.capturePackedAtlas(family, input.project, input.groups, !input.output.composit, 'borrow');
      this.#lifetime.signal.throwIfAborted();
      const bytes = await projectCodec.save(
        { ...project, extensions: { ...project.extensions, glyphLayerCache: snapshot.data } },
        this.#native?.compose
      );
      this.#lifetime.signal.throwIfAborted();
      return bytes;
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

  readonly measureBaseImages = (images: Parameters<typeof measureBaseImages>[0]) =>
    measureBaseImages(images, this.#native?.compose);
  readonly mipPlan = (base: number, min: number, max: number) => getFontMipPlan(base, min, max, this.#native?.compose);
  readonly mipSizes = (base: number, min: number, max: number) =>
    getFontMipSizes(base, min, max, this.#native?.compose);
  async generate(input: GenerationInput, reuse?: AtlasReuse, options: Operation = {}) {
    options.signal?.throwIfAborted();
    const family = await this.#requireSession().families.generate(input, reuse, options);
    options.signal?.throwIfAborted();
    this.#lifetime.signal.throwIfAborted();
    return family;
  }

  async exportRuntime(input: GenerationInput, options: Operation = {}) {
    const output = await exportRuntime(input, this.#requireSession().families, options, this.#native?.compose);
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
    void this.#native?.close();
  }
}
