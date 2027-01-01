import {
  createQuadPolygonSettings,
  serializeProjectImagePolygonSettings
} from '@manticore/project/image-polygon-settings';
import { ImagePolygonizer } from 'image-polygonizer';

import { inspectAlpha } from '../../inspect-alpha';

type LoadedImage = { polygonSettings?: Uint8Array; content: BlobPart; name: string; path: string; type: string };
type LoadedFontPreview = { content: BlobPart; path: string };

export class ImportAssetsSession {
  readonly #imageSettings = new Map<string, Uint8Array>();
  #generation = 0;
  readonly #imagePolygonizer = new ImagePolygonizer();
  readonly #previewUrls = new Map<string, string>();

  async importImages(loadedImages: readonly LoadedImage[]) {
    const generation = this.#generation;
    const previewUrls: Record<string, string> = {};
    const fallback = loadedImages.filter(({ polygonSettings }) => !polygonSettings);
    for (const { content, path, polygonSettings } of loadedImages) {
      if (!polygonSettings) continue;
      this.remove(path);
      this.#imageSettings.set(path, polygonSettings);
      const url = URL.createObjectURL(new Blob([content], { type: 'image/png' }));
      this.#previewUrls.set(path, url);
      previewUrls[path] = url;
    }
    if (!fallback.length) return previewUrls;
    const files = fallback.map(({ content, name, type }) => new File([content], name, { type }));
    const imageConfigs = await this.#imagePolygonizer.importImages(files as unknown as FileList);

    try {
      // The dialog supplies bounded batches. One invalid file must not skip the other assets.
      await Promise.allSettled(
        imageConfigs.map(async (image, index) => {
          if (generation !== this.#generation) return;
          const path = fallback[index].path;
          const { height, width } = image.src;
          const alpha = await inspectAlpha({ bitmap: image.src, threshold: 1 }, true);
          if (generation !== this.#generation) return;
          const settings = createQuadPolygonSettings(
            {
              ...alpha,
              alphaThreshold: 1,
              maxPointCount: 256,
              minimalDistance: 8,
              polygonsApplied: false
            },
            { format: image.type, height, width }
          );
          this.remove(path);
          this.#imageSettings.set(path, serializeProjectImagePolygonSettings(settings));
          if (!image.preview) return;

          const previewUrl = URL.createObjectURL(new Blob([new Uint8Array(image.preview)], { type: 'image/png' }));
          this.#previewUrls.set(path, previewUrl);
          previewUrls[path] = previewUrl;
        })
      );
    } finally {
      imageConfigs.forEach((image) => image.src.close());
    }

    return previewUrls;
  }

  importFontPreviews(loadedPreviews: readonly LoadedFontPreview[]) {
    const previewUrls: Record<string, string> = {};
    loadedPreviews.forEach(({ content, path }) => {
      this.remove(path);
      const previewUrl = URL.createObjectURL(new Blob([content], { type: 'image/png' }));
      this.#previewUrls.set(path, previewUrl);
      previewUrls[path] = previewUrl;
    });
    return previewUrls;
  }

  getAsset(filePath: string) {
    const polygonSettings = this.#imageSettings.get(filePath);
    return polygonSettings ? { filePath, polygonSettings } : { filePath };
  }

  remove(filePath: string) {
    this.#imageSettings.delete(filePath);
    const previewUrl = this.#previewUrls.get(filePath);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    this.#previewUrls.delete(filePath);
  }

  clear() {
    this.#generation++;
    this.#imageSettings.clear();
    this.#previewUrls.forEach((url) => URL.revokeObjectURL(url));
    this.#previewUrls.clear();
  }

  dispose() {
    this.clear();
    this.#imagePolygonizer.cancel();
  }
}
