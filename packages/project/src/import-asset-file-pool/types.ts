import type { AssetType } from '../asset-type';

export type ImportAssetFileTask = {
  assetPath: string;
  assetType: AssetType;
  filePath: string;
  imageSettings: readonly number[] | Uint8Array | undefined;
  index: number;
};

export type AssetWorkerResult = { error: string; index: number };
export type AssetWorkerRequest =
  { kind: 'import'; task: ImportAssetFileTask } | { kind: 'delete'; assetPath: string; index: number };
