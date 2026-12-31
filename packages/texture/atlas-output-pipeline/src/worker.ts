import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parentPort } from 'node:worker_threads';

import png from '../../../../wasm/bitmap-font-compositor.wasm';
import compressor from '../../../../wasm/texture-compressor-algo.wasm';
import { applySpriteMargins, encodeAtlasPng, encodeSpritePngs, initializeCompositor } from '../../../bitmap-fonts/export-core/adapter/src/compositorWasm';
import { packGlyphPixels } from '../../../bitmap-fonts/export-core/adapter/src/packedGlyphPixels';
import { compressTexture, initializeCompressor, premultiplyRgba } from '../../texture-compressor/adapter/src/kernel';
import { type AtlasOutputJob, type AtlasOutputMode, type AtlasOutputStep, encodeAtlasPage, validateAtlasPage } from './index';

const port = parentPort!;
await initializeCompositor(new WebAssembly.Module(png));

port.on('message', async ({ job, directory, output }: { job: AtlasOutputJob; directory: string; output?: AtlasOutputMode }) => {
  let step: AtlasOutputStep = 'colorMargins';
  const done = (step: AtlasOutputStep) => port.postMessage({ step });
  try {
    validateAtlasPage(job);
    const { pixels, width, height, name, sprites } = job;
    const prepared = () => {
      if (sprites?.length) done('colorMargins');
      step = 'png';
    };
    const write = (ext: string, bytes: Uint8Array) =>
      writeFile(join(directory, name + '.' + ext), bytes, { flag: 'wx' });
    if (output === 'sprite-png') {
      // The editor displays straight alpha. Runtime loaders consume raw PMA bytes
      // and must skip their own premultiplication, including during bundling.
      const { preview, runtime } = await encodeSpritePngs(width, height, pixels, sprites, prepared);
      await write('preview.png', preview);
      await write('png', runtime);
      done('png');
      done('complete');
      return;
    }
    if (sprites?.length) await applySpriteMargins(width, height, pixels, sprites);
    prepared();
    if (output === 'sprite' || output === 'font' || output === 'sprite-webp' || output === 'font-webp') {
      // Generate keeps a lossless preview. Standalone WebP exports already have one.
      if (output === 'sprite' || output === 'font') {
        await write('preview.png', await encodeAtlasPng(packGlyphPixels(job)));
        done('png');
      }
      step = 'webp';
      const { encodeAdaptiveWebp } = await import('./webp');
      const mode = output === 'font' || output === 'font-webp' ? 'font-webp' : 'sprite-webp';
      // Sprite and font WebPs share the engine's premultiplied blend mode.
      initializeCompressor(compressor);
      const runtime = premultiplyRgba(pixels);
      await write('webp', await encodeAdaptiveWebp({ width, height, pixels: runtime }, mode));
      done('webp');
      done('complete');
      return;
    }
    initializeCompressor(compressor);
    const result = await encodeAtlasPage(
      { pixels, width, height, marginsApplied: true },
      {
        encodePng: (page) => encodeAtlasPng(packGlyphPixels(page)),
        compress: compressTexture
      },
      job.includeCompressedPreviews,
      (encoded) => {
        done(encoded);
        step = encoded === 'png' ? 'dxt5' : encoded === 'dxt5' ? 'etc2' : 'complete';
      }
    );
    await write('png', result.png);
    for (const format of ['dxt5', 'etc2'] as const) {
      const { data, previewPng } = result[format];
      await write(format, data);
      if (previewPng) await write(format + '.png', previewPng);
    }
    done('complete');
  } catch (error) {
    port.postMessage({ step, error: String(error) });
  }
});
