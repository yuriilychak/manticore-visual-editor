import { packAndRenderPreview, type PreviewRequest } from './previewAtlas';

export type { GlyphDraw, PreviewRequest } from './previewAtlas';

const ctx: Worker = self as unknown as Worker;
ctx.addEventListener('message', async ({ data }: MessageEvent<PreviewRequest>) => {
  try {
    const { rectangles, canvas } = await packAndRenderPreview(data);
    const bitmap = canvas.transferToImageBitmap();
    ctx.postMessage({ rectangles, bitmap }, [bitmap]);
  } catch (error) {
    ctx.postMessage({ error: error instanceof Error ? error.message : String(error) });
  } finally {
    data.sources.forEach((source) => source.close());
  }
});
