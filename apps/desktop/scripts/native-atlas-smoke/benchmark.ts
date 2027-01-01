import {
  createQuadPolygonSettings,
  serializeProjectImagePolygonSettings
} from '@manticore/project/image-polygon-settings';

import { AtlasPreviewBuilder } from '../../src/renderer/components/app-container/renderer/working-screen/detail-section/atlas-preview/atlas-preview-builder';

import { type BenchmarkName, CASES } from './cases';

let options: ConstructorParameters<typeof AtlasPreviewBuilder>[0];
let usedBrowser: boolean;

export async function prepare(parentPath: string, name: BenchmarkName) {
  const api = window.manticore!;
  const project = await api.createProject({ name, parentPath });
  const atlas = await api.createProjectTextureAtlas!(project.path, 2, 'Actors');
  const { count, size } = CASES[name];
  const settings = createQuadPolygonSettings(
    { alphaThreshold: 0, maxPointCount: 32, minimalDistance: 8, polygonsApplied: false },
    { format: 'png', width: size, height: size }
  );
  const polygonSettings = serializeProjectImagePolygonSettings(settings);
  const jobs = Array.from({ length: count }, () => ({ filePath: parentPath + '/tile.png', polygonSettings }));
  const results = await api.importAssets!(project.path, 2, jobs, name);
  const imageIds: number[] = [];
  for (const { asset, error } of results) {
    if (!asset) throw new Error(error ?? 'Fixture import failed');
    await api.moveProjectContent!(project.path, asset.id, atlas.id);
    imageIds.push(asset.id);
  }
  options = {
    projectPath: project.path,
    atlasId: atlas.id,
    atlasIndex: 0,
    imageIds,
    updateProgress: (_index, _progress, stage) => {
      if (stage === 'details.atlasGenerationPadding') usedBrowser = true;
    }
  };
  return atlas.id;
}

export async function measure(native: boolean) {
  usedBrowser = false;
  const start = performance.now();
  await new AtlasPreviewBuilder({ ...options, useBrowserDecoder: !native }).build();
  const ms = performance.now() - start;
  if (usedBrowser === native) throw new Error('Unexpected atlas backend');
  return Math.round(ms);
}

export async function checkCancellation() {
  const controller = new AbortController();
  try {
    await new AtlasPreviewBuilder({
      ...options,
      signal: controller.signal,
      updateProgress: (_index, _progress, stage) => {
        if (stage === 'details.atlasGenerationEncodingWebp') controller.abort();
      }
    }).build();
    throw new Error('Cancelled atlas was published');
  } catch (error) {
    if (!controller.signal.aborted || !String(error).includes('Atlas generation cancelled')) throw error;
  }
  const layout = await window.manticore!.packAtlas!([{ id: 7, width: 12, height: 28 }]);
  if (layout?.width !== 32) throw new Error('Native process did not recover after cancellation');
}
