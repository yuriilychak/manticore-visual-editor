import { rm } from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';

import { AssetType } from '../asset-type';

import { AssetBuilder } from './asset-builder';
import { FontAssetBuilder } from './font-asset-builder';
import { ImageAssetBuilder } from './image-asset-builder';
import type { AssetWorkerRequest, ImportAssetFileTask } from './types';
import { encodeWorkerResult } from './worker-protocol';

const BUILDERS: Partial<Record<AssetType, new (task: ImportAssetFileTask) => AssetBuilder>> = {
  [AssetType.Image]: ImageAssetBuilder,
  [AssetType.Font]: FontAssetBuilder
};

const port = parentPort;
if (!port) throw new Error('Asset worker must run in a worker thread.');

port.on('message', async (request: AssetWorkerRequest) => {
  const index = request.kind === 'import' ? request.task.index : request.index;
  let errorMessage = '';
  try {
    if (request.kind === 'delete') {
      await rm(request.assetPath, { force: true, recursive: true });
    } else {
      const { task } = request;
      const Builder = BUILDERS[task.assetType];
      if (!Builder) throw new Error('Asset type is not supported.');
      await new Builder(task).build();
    }
  } catch (error) {
    errorMessage =
      (error instanceof Error && error.message) || (request.kind === 'delete' ? 'Delete failed.' : 'Import failed.');
  } finally {
    const response = encodeWorkerResult(index, errorMessage);
    port.postMessage(response, [response.buffer]);
  }
});
