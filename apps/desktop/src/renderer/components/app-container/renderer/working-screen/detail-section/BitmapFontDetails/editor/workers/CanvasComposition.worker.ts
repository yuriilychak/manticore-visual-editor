export interface DrawCommand {
  source: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface PixelSource {
  pixels: Uint8Array;
  width: number;
  height: number;
}

interface Request {
  id: number;
  width: number;
  height: number;
  sources: Array<ImageBitmap | PixelSource>;
  commands: DrawCommand[];
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { id, width, height, sources, commands } = data;
  try {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d')!;
    for (const command of commands) {
      const source = sources[command.source];
      if ('pixels' in source) {
        if (command.sw !== command.dw || command.sh !== command.dh)
          throw new Error('Pixel sources cannot be scaled during atlas composition');
        const image = context.createImageData(source.width, source.height);
        image.data.set(source.pixels);
        context.putImageData(
          image,
          command.dx - command.sx,
          command.dy - command.sy,
          command.sx,
          command.sy,
          command.sw,
          command.sh
        );
      } else {
        context.drawImage(
          source,
          command.sx,
          command.sy,
          command.sw,
          command.sh,
          command.dx,
          command.dy,
          command.dw,
          command.dh
        );
      }
    }
    const bitmap = canvas.transferToImageBitmap();
    self.postMessage({ id, bitmap }, { transfer: [bitmap] });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  } finally {
    for (const source of sources) if (!('pixels' in source)) source.close();
  }
};
