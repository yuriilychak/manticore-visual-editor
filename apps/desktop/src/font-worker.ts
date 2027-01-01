import type { NativeTools } from '@manticore/project';
import type { IpcMain, WebContents } from 'electron';

export function registerFontWorkers(ipc: IpcMain, tools: NativeTools) {
  const sessions = new Map<WebContents, { worker: NativeTools; dispose: () => void }>();
  function session(sender: WebContents) {
    const current = sessions.get(sender);
    if (current) return current.worker;
    const worker = tools.createFontWorker();
    const dispose = () => {
      sender.removeListener('destroyed', dispose);
      sender.removeListener('did-navigate', dispose);
      sender.removeListener('render-process-gone', dispose);
      sessions.delete(sender);
      worker.stop();
    };
    sessions.set(sender, { worker, dispose });
    sender.once('destroyed', dispose);
    sender.once('did-navigate', dispose);
    sender.once('render-process-gone', dispose);
    return worker;
  }
  ipc.handle('fonts:compose', ({ sender }, operation: string, inputs: Uint8Array[]) => {
    // Saved snapshots can be exported without an open editor session.
    const worker = sessions.get(sender)?.worker;
    if (
      !worker &&
      [
        'runtime',
        'mips',
        'decodeProject',
        'editorFont',
        'validateGlyph',
        'validateAtlas',
        'validateMetrics',
        'validateKerning'
      ].includes(operation)
    )
      return tools.composeFont(operation, inputs);
    return session(sender).composeFont(operation, inputs);
  });
  ipc.handle('fonts:close', ({ sender }) => sessions.get(sender)?.dispose());
  ipc.handle('fonts:request', async ({ sender }, kind: string, payload: unknown, fallback?: string) => {
    if (kind === 'open' || kind === 'validate') {
      if (!(payload instanceof Uint8Array)) throw new Error('Expected font bytes');
      if (kind === 'validate') {
        await tools.openFont(payload, undefined, true);
        return;
      }
      return session(sender).openFont(payload, fallback);
    }
    const worker = sessions.get(sender)?.worker;
    if (!worker) throw new Error('Font session closed');
    if (kind === 'pairs') return worker.fontPairs(payload);
    if (kind === 'raster') return worker.rasterGlyphs(payload);
    throw new Error('Invalid font command');
  });
}
