import { expect, test } from '@jest/globals';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createCanvas, loadImage } from '@napi-rs/canvas';

import { AssetType } from '../../asset-type';
import { NativeTools } from '../../native-tools';
import { createProject, getProjectAssetFolderPath, getProjectInfo, importProjectAssets, loadProjectFontDetails } from '../../project';
import { materializeImportAssetFiles } from '../import-asset-file-pool';

test('imports a font with a transparent white preview and Unicode coverage', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'manticore-font-import-'));
  const fontPath = path.join(__dirname, 'fixtures', 'NotoSansLycian-Regular.ttf');

  try {
    const projectPath = path.join(root, 'Example');
    await createProject(projectPath, 'Example');

    const [result] = await importProjectAssets(projectPath, 2, [{ filePath: fontPath }]);
    expect(result.error).toBeNull();
    expect(result.asset?.type).toBe(AssetType.Font);

    const assetPath = path.join(projectPath, 'src', 'assets', '00003');
    await expect(getProjectAssetFolderPath(projectPath, 3)).resolves.toBe(assetPath);
    await expect(getProjectAssetFolderPath(projectPath, 2)).resolves.toBeNull();
    expect(await readFile(path.join(assetPath, 'source'))).toEqual(await readFile(fontPath));
    await expect(access(path.join(assetPath, 'polygon-settings'))).rejects.toMatchObject({ code: 'ENOENT' });
    const preview = await readFile(path.join(assetPath, 'preview.png'));
    expect(preview.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(preview.readUInt32BE(16)).toBe(256);
    expect(preview.readUInt32BE(20)).toBe(256);

    const canvas = createCanvas(256, 256);
    const context = canvas.getContext('2d');
    context.drawImage(await loadImage(preview), 0, 0);
    const pixels = context.getImageData(0, 0, 256, 256).data;
    expect(pixels[3]).toBe(0);
    expect(Array.from({ length: 256 * 256 }, (_, index) => pixels[index * 4 + 3]).some((alpha) => alpha > 0)).toBe(
      true
    );
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 3] > 0) expect([pixels[index], pixels[index + 1], pixels[index + 2]]).toEqual([255, 255, 255]);
    }

    const info = JSON.parse(await readFile(path.join(assetPath, 'font-info.json'), 'utf8'));
    expect(info.familyName).toBe('Noto Sans Lycian');
    expect(info.codePointRanges.some(([start, end]: number[]) => start <= 0x10280 && end >= 0x10280)).toBe(true);
    expect(info.unicodeBlocks.find((block: { name: string }) => block.name === 'Lycian').glyphCount).toBeGreaterThan(0);
    const tools = new NativeTools(path.resolve(__dirname, '../../../../../native/target/release/manticore-tools'));
    try {
      const [thumbnail] = await tools.inspectFonts([{ filePath: fontPath }]);
      expect(thumbnail.length).toBeGreaterThan(0);
      const [native] = await importProjectAssets(
        projectPath, 2, [{ filePath: fontPath }], undefined, undefined, tools.inspectFonts.bind(tools)
      );
      expect(native.error).toBeNull();
      const imported = await loadProjectFontDetails(projectPath, native.asset!.id);
      expect(imported.info).toEqual(info);
      expect(Buffer.from(imported.preview)).toEqual(Buffer.from(thumbnail));
    } finally {
      tools.stop();
    }
    const details = await loadProjectFontDetails(projectPath, 3);
    expect(details.info).toEqual(info);
    expect(Buffer.from(details.preview)).toEqual(preview);
    expect(
      (await getProjectInfo(projectPath)).content?.some((item) => item.id === 3 && item.type === AssetType.Font)
    ).toBe(true);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('does not create an asset directory for an unsupported type', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'manticore-unsupported-asset-'));
  const assetPath = path.join(root, '00001');
  try {
    const errors = await materializeImportAssetFiles([
      { assetPath, assetType: AssetType.None, filePath: 'missing', imageSettings: undefined, index: 70_000 }
    ]);
    expect(errors.get(70_000)).toBe('Asset type is not supported.');
    await expect(access(assetPath)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
