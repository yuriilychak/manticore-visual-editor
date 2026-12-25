import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parentPort } from 'node:worker_threads';

import png from '../../../bitmap-fonts/export-core/core/target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm';
import { encodeAtlasPng, initializeCompositor } from '../../../bitmap-fonts/export-core/src/compositorWasm';
import { packGlyphPixels } from '../../../bitmap-fonts/export-core/src/packedGlyphPixels';
import margins from '../../../../lib/texture-atlas-clusterizer.wasm';
import { apply_color_margin, initSync as initMargins } from '../../texture-atlas-clusterizer/adapter/src/wasm_glue';
import { compressTexture } from '../../texture-compressor/adapter/src/kernel';
import { initSync as initCompressor } from '../../texture-compressor/adapter/src/wasm_glue';
import compressor from '../../texture-compressor/core/dist/texture-compressor.wasm';
import { type AtlasOutputJob, type AtlasOutputStep, encodeAtlasPage, prepareAtlasPage } from './index';

const port = parentPort!;
initCompressor(compressor);
initMargins(margins);
await initializeCompositor(new WebAssembly.Module(png));

port.on('message', async ({ job, directory }: { job: AtlasOutputJob; directory: string }) => {
  let step: AtlasOutputStep = 'colorMargins';
  const done = (step: AtlasOutputStep) => port.postMessage({ step });
  try {
    if (job.sprites?.length) {
      await prepareAtlasPage(job, {
        async applyColorMargins(pixels, stride, sprites) {
          const source = pixels.slice();
          for (const sprite of sprites) {
            const width = sprite.width + 4,
              height = sprite.height + 4;
            const offset = (row: number) => ((sprite.y - 2 + row) * stride + sprite.x - 2) * 4;
            const data = new Uint8Array(width * height * 4);
            for (let y = 0; y < height; y++) data.set(source.subarray(offset(y), offset(y) + width * 4), y * width * 4);
            const result = apply_color_margin(data, width, height, 2, sprite.scaleFix);
            // The scale-fix kernel extrudes alpha too. Output margins only extend RGB.
            if (sprite.scaleFix) {
              for (let i = 3; i < result.length; i += 4) result[i] = data[i];
            }
            for (let y = 0; y < height; y++) pixels.set(result.subarray(y * width * 4, (y + 1) * width * 4), offset(y));
          }
        }
      });
      done(step);
    }
    step = 'png';
    const { pixels, width, height, name } = job;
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
    const write = (ext: string, bytes: Uint8Array) =>
      writeFile(join(directory, name + '.' + ext), bytes, { flag: 'wx' });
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
