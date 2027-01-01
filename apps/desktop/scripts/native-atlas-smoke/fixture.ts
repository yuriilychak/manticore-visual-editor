import {
  createQuadPolygonSettings,
  serializeProjectImagePolygonSettings
} from '@manticore/project/image-polygon-settings';

import { AtlasPreviewBuilder } from '../../src/renderer/components/app-container/renderer/working-screen/detail-section/atlas-preview/atlas-preview-builder';
import {
  createBrowserImageUpdate,
  createImageUpdate
} from '../../src/renderer/components/app-container/renderer/working-screen/detail-section/image-details/controller/helpers';

export async function generate(parentPath: string, native: boolean) {
  const api = window.manticore!;
  if (!!api.packPolygons !== native || !!api.packQuad !== native || !!api.renderSprites !== native)
    throw new Error('Unexpected atlas backend');
  const ids: Record<string, number> = {};
  for (const name of ['Sprites', 'Polygons', 'Formats']) ids[name] = await build(parentPath, native, name);
  ids.Grayscale = await build(parentPath, native, 'Grayscale');
  const project = await api.createProject({ name: 'Fonts', parentPath });
  const font = await api.createProjectBitmapFont!(project.path, 2, 'Labels');
  ids.Fonts = font.id;
  await api.saveBitmapFontData!(project.path, font.id, Uint8Array.of(1));
  const jobs = ['font', 'font-1'].map((name, index) => {
    const width = 16 - index,
      height = 8 + index;
    const pixels = new Uint8Array(width * height * 4);
    for (let i = 0; i < pixels.length; i += 4) pixels.set([100, 88, 155, (i * 7) % 256], i);
    return { name, assetId: font.id, subfolder: 'generated', marginsApplied: true as const, width, height, pixels };
  });
  const files = jobs.map(({ name }) => ({ name: name + '.mbf', data: Uint8Array.of(1, 2, 3) }));
  const status = await api.saveBitmapFontGeneration!(project.path, font.id, 1, files, jobs, () => {});
  if (status.generatedVersion !== 1) throw new Error('Font publication failed');
  return ids;
}

async function build(parentPath: string, native: boolean, name: string) {
  const grayscale = name === 'Grayscale';
  const polygon = name === 'Polygons';
  const api = window.manticore!;
  const project = await api.createProject({ name, parentPath });
  const atlas = await api.createProjectTextureAtlas!(project.path, 2, 'Actors');
  const imageIds: number[] = [];
  for (const [width, height] of [
    [28, 12],
    [12, 28]
  ]) {
    const format = name === 'Formats' ? (width === 28 ? 'jpeg' : 'webp') : 'png';
    const settings = createQuadPolygonSettings(
      { alphaThreshold: 0, maxPointCount: 32, minimalDistance: 8, polygonsApplied: false },
      { format, width, height }
    );
    if (polygon && width === 28) {
      settings.polygonsApplied = true;
      settings.alphaCrop = settings.crop;
      settings.polygons = [0, 16].map((x) => ({
        ...settings.polygons[0],
        points: Uint16Array.from([x, 0, x + 12, 0, x, 12]),
        triangles: Uint8Array.from([0, 1, 2])
      }));
    }
    const filePath = parentPath + (grayscale ? '/gray-' : '/') + width + '.' + format;
    const [loaded] = await api.loadImportImages!([filePath]);
    if (!!loaded.polygonSettings !== (native && !grayscale)) throw new Error('Unexpected image import backend');
    if (loaded.polygonSettings) {
      const preview = await createImageBitmap(new Blob([loaded.content], { type: 'image/png' }));
      if (preview.width !== 256 || preview.height !== 256) throw new Error('Invalid native preview');
      preview.close();
    }
    const [result] = await api.importAssets!(
      project.path,
      2,
      [
        {
          filePath,
          polygonSettings: (!polygon && loaded.polygonSettings) || serializeProjectImagePolygonSettings(settings)
        }
      ],
      String(width)
    );
    if (!result.asset) throw new Error(result.error ?? 'Image import failed');
    if (native && name === 'Sprites' && width === 28) {
      const id = result.asset.id;
      const source = await api.loadImageSource!(project.path, id);
      for (const generatePolygons of [false, true]) {
        const options = {
          generatePolygons,
          alphaThreshold: 1,
          maxPointCount: 32,
          minimalDistance: 1,
          colorMargin: false,
          transparentPadding: false,
          meshesEnabled: false,
          format: 'png'
        };
        const expected = await createBrowserImageUpdate(source, options);
        const prepared = await api.prepareImage!(project.path, id, options);
        if (!prepared || (generatePolygons && !prepared.polygons?.length)) throw new Error('Native geometry missing');
        const actual = await createImageUpdate(project.path, id, options);
        const normalize = (value: unknown) =>
          JSON.stringify(value, (_key, item) =>
            item && typeof item === 'object' && !Array.isArray(item)
              ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
              : item
          );
        if (normalize(actual) !== normalize(expected))
          throw new Error('Image geometry differs: ' + normalize(actual) + ' / ' + normalize(expected));
      }
      console.log('Native quad and polygon settings match');
    }
    await api.moveProjectContent!(project.path, result.asset.id, atlas.id);
    imageIds.push(result.asset.id);
  }
  if (polygon) {
    const frames = [0, 1, 0, 0, 1, 1, 0, 1, 0, 1].map((index, i) => ({
      id: 304 + i,
      spriteId: imageIds[index],
      offsetX: i === 3 ? -7 : 1,
      offsetY: -i
    }));
    await api.saveSpritesheets!(project.path, {
      characters: {
        Hero: {
          id: 301,
          width: 32,
          height: 32,
          skins: {
            Default: { id: 302, animations: { Idle: { id: 303, fps: 256, offsetX: 1, offsetY: 2, frames } } }
          }
        }
      }
    });
  }
  const steps: string[] = [];
  await new AtlasPreviewBuilder({
    projectPath: project.path,
    atlasId: atlas.id,
    atlasIndex: 0,
    imageIds,
    updateProgress: (_index, _progress, step) => steps.push(step)
  }).build();
  if (!steps.includes('details.atlasGenerationEncodingWebp'))
    throw new Error('Missing WebP progress for ' + name + ' ' + steps.join(', '));
  if (steps.includes('details.atlasGenerationPadding') === (native && !grayscale))
    throw new Error('Unexpected render fallback for ' + name);
  const { quad } = await api.loadTextureAtlas!(project.path, atlas.id);
  if (polygon) {
    if (quad.items.length !== 3 || !steps.includes('details.atlasGenerationPackingProgress'))
      throw new Error('Missing polygon placements');
  } else if (quad.width !== 32 || quad.items.length !== 2 || !quad.items.some((item) => item.rotated))
    throw new Error('Expected one rotated sprite in a 32px atlas');
  if (native && name === 'Sprites') {
    const rejected = await api.renderSprites!(project.path, atlas.id, quad, {}, () => {}).then(
      () => false,
      (error) => String(error).includes('changed while packing')
    );
    if (!rejected) throw new Error('Expected stale native job rejection');
  }
  return atlas.id;
}
