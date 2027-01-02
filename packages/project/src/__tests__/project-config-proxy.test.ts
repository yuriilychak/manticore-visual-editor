import { afterEach, describe, expect, test } from '@jest/globals';
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { AssetType } from '../asset-type';
import { createQuadPolygonSettings, serializeProjectImagePolygonSettings } from '../image-polygon-settings';
import { createProject, deleteProjectContent, duplicateProjectContent, importProjectAssets } from '../project';
import { ProjectConfigProxy } from '../project-config-proxy';

describe('ProjectConfigProxy', () => {
  let projectPath = '';
  const imageSettings = () =>
    serializeProjectImagePolygonSettings(
      createQuadPolygonSettings(
        { alphaThreshold: 0, maxPointCount: 32, minimalDistance: 8, polygonsApplied: false },
        { format: 'png', height: 1, width: 1 }
      )
    );

  afterEach(async () => {
    if (projectPath) await rm(projectPath, { force: true, recursive: true });
  });

  test('allocates and reloads 32-bit asset IDs without wrapping at the maximum', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');
    await createProject(destination, 'Example');
    const config = await ProjectConfigProxy.load(destination);
    await config.addAsset('Image', 2, AssetType.Image, 65535);
    const folder = await config.addFolder('Folder', 2);
    expect(folder.id).toBe(65536);
    await config.addFolder('Child', folder.id);
    await config.addAsset('Font', 2, AssetType.Font, 0xffffffff);

    const loaded = await ProjectConfigProxy.load(destination);
    expect(loaded.content).toEqual(config.content);
    expect(() => loaded.getNextContentId()).toThrow('maximum number of assets');
    await expect(loaded.addAsset('Overflow', 2, AssetType.Image, 0x100000000)).rejects.toThrow('Asset ID is invalid');
  });

  test('creates a single manifest with the root folder and default bundle', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');

    await createProject(destination, 'Example');

    await expect(access(path.join(destination, 'src', 'assets'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(path.join(destination, 'src', '00002', 'config.json'))).rejects.toMatchObject({
      code: 'ENOENT'
    });
    await expect(readFile(path.join(destination, 'src', 'config.json'), 'utf8')).resolves.toBe(
      `${JSON.stringify(
        {
          content: [
            { id: 1, name: '', parentId: 0, type: 1, version: 0 },
            { id: 2, name: 'default_bundle', parentId: 1, type: 2, version: 0 }
          ],
          name: 'Example',
          version: 0
        },
        null,
        2
      )}\n`
    );
  });

  test('repairs an invalid generated atlas layout while preserving its content', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');
    await createProject(destination, 'Example');
    const configPath = path.join(destination, 'src', 'config.json');
    const atlasPath = path.join(destination, 'src', 'assets', '00003');
    await mkdir(atlasPath, { recursive: true });
    await writeFile(path.join(atlasPath, 'quad.json'), '{"invalid":true}');
    await writeFile(
      configPath,
      JSON.stringify({
        content: [
          { id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { id: 2, name: 'default_bundle', parentId: 1, type: 2, version: 0 },
          {
            id: 3,
            name: 'Atlas',
            parentId: 2,
            type: 5,
            version: 0,
            quad: { height: 1024, items: [{ id: 4, rotated: false, x: -1, y: 0 }], outdated: false, width: 1024 }
          },
          { id: 4, name: 'hero', parentId: 3, type: 4, version: 0 }
        ],
        name: 'Example',
        version: 0
      })
    );

    const loaded = await ProjectConfigProxy.load(destination);

    expect(loaded.content.find(({ id }) => id === 3)).toEqual({
      id: 3,
      name: 'Atlas',
      parentId: 2,
      type: 5,
      version: 0
    });
    await expect(access(path.join(atlasPath, 'quad.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    const saved = JSON.parse(await readFile(configPath, 'utf8')) as { content: Array<{ id: number; quad?: unknown }> };
    expect(saved.content.find(({ id }) => id === 3)).not.toHaveProperty('quad');
  });

  test('stores multiple polygon placements for one atlas image', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src', 'assets', '00003'), { recursive: true });
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { id: 2, name: 'Bundle', parentId: 1, type: 2, version: 0 },
          { id: 3, name: 'Atlas', parentId: 2, type: 5, version: 0 },
          { id: 4, name: 'Sprite', parentId: 3, type: 4, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );
    const quad = {
      height: 64,
      items: [
        { id: 4, localX: 4, localY: 8, polygonIndex: 0, rotated: false, rotation: 0, x: 2, y: 2 },
        { id: 4, localX: 32, localY: 24, polygonIndex: 1, rotated: true, rotation: 90, x: 20, y: 4 }
      ],
      outdated: false,
      width: 64
    };

    await (await ProjectConfigProxy.load(projectPath)).setTextureAtlasQuad(3, quad);

    await expect(ProjectConfigProxy.load(projectPath)).resolves.toBeInstanceOf(ProjectConfigProxy);
    await expect(readFile(path.join(projectPath, 'src', 'assets', '00003', 'quad.json'), 'utf8')).resolves.toBe(
      `${JSON.stringify(quad, null, 2)}\n`
    );
  });

  test('rejects invalid source names without truncating and accepts library names for the same files', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');
    await createProject(destination, 'Example');
    const image = { filePath: path.join(projectPath, '猫.PNG'), polygonSettings: imageSettings() };
    const font = { filePath: path.join(projectPath, 'x'.repeat(33) + '.ttf') };
    await writeFile(image.filePath, new Uint8Array([1, 2, 3]));
    await copyFile(
      path.join(__dirname, '..', 'import-asset-file-pool', '__tests__', 'fixtures', 'NotoSansLycian-Regular.ttf'),
      font.filePath
    );
    const rejected = await importProjectAssets(destination, 2, [image, font, { ...image, name: 'bad\b' }]);
    for (const result of rejected) expect(result.error).toContain('printable ASCII');
    const accepted = await importProjectAssets(destination, 2, [
      { ...image, name: 'Cat' },
      { ...font, name: 'A'.repeat(32) }
    ]);
    expect(accepted.map(({ asset }) => asset?.name)).toEqual(['Cat', 'A'.repeat(32)]);
    await access(image.filePath);
    await access(font.filePath);
  });

  test('imports image and font assets with unique names and polygon settings', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');
    const imagePath = path.join(projectPath, 'hero.png');
    const fontPath = path.join(projectPath, 'hero.ttf');
    await writeFile(imagePath, new Uint8Array([1, 2, 3]));
    await copyFile(
      path.join(__dirname, '..', 'import-asset-file-pool', '__tests__', 'fixtures', 'NotoSansLycian-Regular.ttf'),
      fontPath
    );
    await createProject(destination, 'Example');

    await expect(
      importProjectAssets(destination, 2, [
        { filePath: imagePath, polygonSettings: imageSettings() },
        { filePath: fontPath }
      ])
    ).resolves.toEqual([
      { asset: { id: 3, name: 'hero', parentId: 2, type: 4, version: 0 }, error: null, filePath: imagePath },
      { asset: { id: 4, name: 'hero (1)', parentId: 2, type: 6, version: 0 }, error: null, filePath: fontPath }
    ]);
    await expect(readFile(path.join(destination, 'src', 'assets', '00003', 'source'))).resolves.toEqual(
      Buffer.from([1, 2, 3])
    );
    await expect(readFile(path.join(destination, 'src', 'assets', '00003', 'polygon-settings'))).resolves.toEqual(
      Buffer.from(imageSettings())
    );
    await expect(access(path.join(destination, 'src', 'assets', '00003', 'asset'))).rejects.toMatchObject({
      code: 'ENOENT'
    });
    await expect(access(path.join(destination, 'src', 'assets', '00003', 'preview'))).rejects.toMatchObject({
      code: 'ENOENT'
    });
    await expect(readFile(path.join(destination, 'src', 'assets', '00004', 'source'))).resolves.toEqual(
      await readFile(fontPath)
    );
    const config = JSON.parse(await readFile(path.join(destination, 'src', 'config.json'), 'utf8')) as {
      content: Array<{ data: unknown; id: number }>;
    };
    expect(config.content.find(({ id }) => id === 3)).not.toHaveProperty('data');
  });

  test('duplicates a selected subtree with unique names and independent asset files', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');
    const imagePath = path.join(projectPath, 'hero.png');
    await writeFile(imagePath, new Uint8Array([1, 2, 3]));
    await createProject(destination, 'Example');
    await importProjectAssets(destination, 2, [{ filePath: imagePath, polygonSettings: imageSettings() }]);

    await expect(duplicateProjectContent(destination, [2])).resolves.toEqual([
      { id: 4, name: 'default_bundle (1)', parentId: 1, type: 2, version: 0 },
      { id: 5, name: 'hero', parentId: 4, type: 4, version: 0 }
    ]);
    await expect(readFile(path.join(destination, 'src', 'assets', '00005', 'source'))).resolves.toEqual(
      Buffer.from([1, 2, 3])
    );
    await expect(readFile(path.join(destination, 'src', 'assets', '00005', 'polygon-settings'))).resolves.toEqual(
      Buffer.from(imageSettings())
    );
  });

  test('duplicates nested folders, atlases, and images that were moved after creation', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');
    const imagePath = path.join(projectPath, 'hero.png');
    await writeFile(imagePath, new Uint8Array([1, 2, 3]));
    await createProject(destination, 'Example');
    await importProjectAssets(destination, 2, [{ filePath: imagePath, polygonSettings: imageSettings() }]);
    const config = await ProjectConfigProxy.load(destination);
    await config.addFolder('Characters', 2);
    await config.addTextureAtlas('Atlas', 4);
    await (await ProjectConfigProxy.load(destination)).moveContent(3, 5);

    await expect(duplicateProjectContent(destination, [2])).resolves.toEqual([
      { id: 6, name: 'default_bundle (1)', parentId: 1, type: 2, version: 0 },
      { id: 7, name: 'Characters', parentId: 6, type: AssetType.Folder, version: 0 },
      { id: 8, name: 'Atlas', parentId: 7, type: 5, version: 0 },
      { id: 9, name: 'hero', parentId: 8, type: 4, version: 0 }
    ]);
    await expect(readFile(path.join(destination, 'src', 'assets', '00009', 'source'))).resolves.toEqual(
      Buffer.from([1, 2, 3])
    );
    await expect(readFile(path.join(destination, 'src', 'assets', '00009', 'polygon-settings'))).resolves.toEqual(
      Buffer.from(imageSettings())
    );
  });

  test('plans unique names and IDs before creating asset files', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');
    const imagePath = path.join(projectPath, 'hero.png');
    const duplicateImagePath = path.join(projectPath, 'hero.jpg');
    await writeFile(imagePath, new Uint8Array([1]));
    await writeFile(duplicateImagePath, new Uint8Array([2]));
    await createProject(destination, 'Example');

    await expect(
      importProjectAssets(destination, 2, [
        { filePath: imagePath, polygonSettings: imageSettings() },
        { filePath: duplicateImagePath, polygonSettings: imageSettings() }
      ])
    ).resolves.toEqual([
      { asset: { id: 3, name: 'hero', parentId: 2, type: 4, version: 0 }, error: null, filePath: imagePath },
      {
        asset: { id: 4, name: 'hero (1)', parentId: 2, type: 4, version: 0 },
        error: null,
        filePath: duplicateImagePath
      }
    ]);
    await expect(readFile(path.join(destination, 'src', 'assets', '00003', 'source'))).resolves.toEqual(
      Buffer.from([1])
    );
    await expect(readFile(path.join(destination, 'src', 'assets', '00004', 'source'))).resolves.toEqual(
      Buffer.from([2])
    );
  });

  test('deletes a content subtree and its asset directories', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    const destination = path.join(projectPath, 'Example');
    await createProject(destination, 'Example');
    await writeFile(
      path.join(destination, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { id: 2, name: 'default_bundle', parentId: 1, type: 2, version: 0 },
          { id: 3, name: 'Sprites', parentId: 2, type: 3, version: 0 },
          { id: 4, name: 'hero', parentId: 3, type: 4, version: 0 },
          { id: 5, name: 'font', parentId: 2, type: 6, version: 0 }
        ],
        name: 'Example',
        version: 0
      })
    );
    await mkdir(path.join(destination, 'src', 'assets', '00004'), { recursive: true });
    await mkdir(path.join(destination, 'src', 'assets', '00005'), { recursive: true });
    await writeFile(path.join(destination, 'src', 'assets', '00004', 'source'), 'image');
    await writeFile(path.join(destination, 'src', 'assets', '00005', 'source'), 'font');

    await expect(deleteProjectContent(destination, [2, 5])).resolves.toEqual(expect.arrayContaining([2, 3, 4, 5]));
    await expect(access(path.join(destination, 'src', 'assets', '00004'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(access(path.join(destination, 'src', 'assets', '00005'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(path.join(destination, 'src', 'config.json'), 'utf8')).resolves.toContain('"id": 1');
  });

  test('stores folders by IDs and updates only the moved folder parent', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { data: null, id: 2, name: 'Assets', parentId: 1, type: 1, version: 0 },
          { data: null, id: 3, name: 'Images', parentId: 2, type: 1, version: 0 },
          { data: null, id: 4, name: 'Resources', parentId: 1, type: 1, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );
    const projectConfig = await ProjectConfigProxy.load(projectPath);

    const movedFolder = await projectConfig.moveFolder(2, 4);

    expect(movedFolder).toEqual({ id: 2, name: 'Assets', parentId: 4, type: 1, version: 0 });
    const savedConfig = JSON.parse(await readFile(path.join(projectPath, 'src', 'config.json'), 'utf8')) as {
      content: { id: number; parentId: number }[];
    };

    expect(savedConfig.content).toEqual([
      { id: 1, name: '', parentId: 0, type: 1, version: 0 },
      { id: 2, name: 'Assets', parentId: 4, type: 1, version: 0 },
      { id: 3, name: 'Images', parentId: 2, type: 1, version: 0 },
      { id: 4, name: 'Resources', parentId: 1, type: 1, version: 0 }
    ]);
  });

  test('renames bundles and rejects sibling name conflicts', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { data: null, id: 2, name: 'default_bundle', parentId: 1, type: 2, version: 0 },
          { data: null, id: 3, name: 'Assets', parentId: 1, type: 1, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );
    const projectConfig = await ProjectConfigProxy.load(projectPath);

    await expect(projectConfig.renameBundle(2, 'Assets')).rejects.toThrow('A sibling with this name already exists.');
    await expect(projectConfig.renameBundle(2, 'Main bundle')).resolves.toEqual({
      id: 2,
      name: 'Main bundle',
      parentId: 1,
      type: 2,
      version: 0
    });

    const savedConfig = JSON.parse(await readFile(path.join(projectPath, 'src', 'config.json'), 'utf8')) as {
      content: { id: number; name: string }[];
    };
    expect(savedConfig.content.find((item) => item.id === 2)?.name).toBe('Main bundle');
  });

  test('moves a bundle to another project folder', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { data: null, id: 2, name: 'default_bundle', parentId: 1, type: 2, version: 0 },
          { data: null, id: 3, name: 'Assets', parentId: 1, type: 1, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );

    await expect((await ProjectConfigProxy.load(projectPath)).moveBundle(2, 3)).resolves.toEqual({
      id: 2,
      name: 'default_bundle',
      parentId: 3,
      type: 2,
      version: 0
    });
  });

  test('renames moved content when its target already has a sibling with the same name', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { data: null, id: 2, name: 'Source', parentId: 1, type: 1, version: 0 },
          { data: null, id: 3, name: 'Target', parentId: 1, type: 1, version: 0 },
          { data: null, id: 4, name: 'Item', parentId: 2, type: 1, version: 0 },
          { data: null, id: 5, name: 'Item', parentId: 3, type: 1, version: 0 },
          { data: null, id: 6, name: 'Item', parentId: 2, type: 2, version: 0 },
          { data: null, id: 7, name: 'Source bundle', parentId: 2, type: 2, version: 0 },
          { data: null, id: 8, name: 'Target bundle', parentId: 2, type: 2, version: 0 },
          { data: null, id: 9, name: 'Item', parentId: 7, type: 3, version: 0 },
          { data: null, id: 10, name: 'Item', parentId: 8, type: 3, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );
    const projectConfig = await ProjectConfigProxy.load(projectPath);

    await expect(projectConfig.moveFolder(4, 3)).resolves.toMatchObject({ id: 4, name: 'Item (1)', parentId: 3 });
    await expect(projectConfig.moveBundle(6, 3)).resolves.toMatchObject({ id: 6, name: 'Item (2)', parentId: 3 });
    await expect(projectConfig.moveContent(9, 8)).resolves.toMatchObject({ id: 9, name: 'Item (1)', parentId: 8 });
  });

  test('adds a bundle to a project folder with a new ID', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { data: null, id: 2, name: 'Assets', parentId: 1, type: 1, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );

    await expect((await ProjectConfigProxy.load(projectPath)).addBundle('Sprites', 2)).resolves.toEqual({
      id: 3,
      name: 'Sprites',
      parentId: 2,
      type: 2,
      version: 0
    });
    await expect((await ProjectConfigProxy.load(projectPath)).addBundle('Sprites', 2)).rejects.toThrow(
      'A sibling with this name already exists.'
    );
  });

  test('adds bundle folders and texture atlases beneath a bundle', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { data: null, id: 2, name: 'default_bundle', parentId: 1, type: 2, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );
    const projectConfig = await ProjectConfigProxy.load(projectPath);

    await expect(projectConfig.addFolder('Sprites', 2)).resolves.toEqual({
      id: 3,
      name: 'Sprites',
      parentId: 2,
      type: AssetType.Folder,
      version: 0
    });
    await expect(projectConfig.addTextureAtlas('Characters', 3)).resolves.toEqual({
      id: 4,
      name: 'Characters',
      parentId: 3,
      type: 5,
      version: 0
    });
  });

  test('creates bitmap fonts in bundles and bundle folders and accepts only fonts', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-bitmap-font-'));
    const destination = path.join(projectPath, 'Example');
    await createProject(destination, 'Example');
    const config = await ProjectConfigProxy.load(destination);
    const projectFolder = await config.addFolder('Outside', 1);
    const bundleFolder = await config.addFolder('Fonts', 2);
    const atlas = await config.addTextureAtlas('Atlas', 2);
    const bitmapFont = await config.addBitmapFont('UI bitmap', bundleFolder.id);
    const font = await config.addAsset('Typeface', 2, AssetType.Font);
    const image = await config.addAsset('Sprite', 2, AssetType.Image);

    expect(bitmapFont.type).toBe(AssetType.BitmapFont);
    await expect(config.addBitmapFont('Invalid', projectFolder.id)).rejects.toThrow();
    await expect(config.addBitmapFont('Invalid', atlas.id)).rejects.toThrow();
    await expect(config.moveContent(font.id, bitmapFont.id)).resolves.toMatchObject({ parentId: bitmapFont.id });
    await expect(config.moveContent(image.id, bitmapFont.id)).rejects.toThrow();
    await expect(config.moveContent(atlas.id, bitmapFont.id)).rejects.toThrow();
    await expect(config.moveContent(font.id, atlas.id)).rejects.toThrow();
    await expect(config.renameBitmapFont(bitmapFont.id, 'UI glyphs')).resolves.toMatchObject({ name: 'UI glyphs' });
    await expect(config.duplicateContent([bitmapFont.id], 2, false)).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ type: AssetType.BitmapFont, parentId: 2 }),
      expect.objectContaining({ type: AssetType.Font })
    ]));
    await expect(ProjectConfigProxy.load(destination)).resolves.toBeInstanceOf(ProjectConfigProxy);
  });

  test('moves bundle content to compatible bundle, bundle-folder, and atlas targets', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { data: null, id: 2, name: 'Main', parentId: 1, type: 2, version: 0 },
          { data: null, id: 3, name: 'Nested', parentId: 1, type: 2, version: 0 },
          { data: null, id: 4, name: 'Source', parentId: 2, type: 3, version: 0 },
          { data: null, id: 5, name: 'Target', parentId: 2, type: 3, version: 0 },
          { data: null, id: 6, name: 'Characters', parentId: 2, type: 5, version: 0 },
          { data: null, id: 7, name: 'Hero', parentId: 2, type: 4, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );
    const projectConfig = await ProjectConfigProxy.load(projectPath);

    await expect(projectConfig.moveContent(4, 5)).resolves.toMatchObject({ id: 4, parentId: 5 });
    await expect(projectConfig.moveContent(3, 4)).resolves.toMatchObject({ id: 3, parentId: 4 });
    await expect(projectConfig.moveContent(6, 5)).resolves.toMatchObject({ id: 6, parentId: 5 });
    await expect(projectConfig.moveContent(7, 6)).resolves.toMatchObject({ id: 7, parentId: 6 });
    await expect(projectConfig.moveContent(5, 4)).rejects.toThrow('Content cannot be moved into itself.');
  });

  test('nests atlas folders and converts image-only bundle folders at atlas boundaries', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: AssetType.ProjectFolder, version: 0 },
          { data: null, id: 2, name: 'Main', parentId: 1, type: AssetType.Bundle, version: 0 },
          { data: null, id: 3, name: 'Atlas', parentId: 2, type: AssetType.TextureAtlas, version: 0 },
          { data: null, id: 4, name: 'Sprites', parentId: 2, type: AssetType.BundleFolder, version: 0 },
          { data: null, id: 5, name: 'Nested', parentId: 4, type: AssetType.BundleFolder, version: 0 },
          { data: null, id: 6, name: 'Hero', parentId: 5, type: AssetType.Image, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );
    const projectConfig = await ProjectConfigProxy.load(projectPath);

    expect(JSON.parse(await readFile(path.join(projectPath, 'src', 'config.json'), 'utf8')).content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 4, type: AssetType.Folder }),
        expect.objectContaining({ id: 5, type: AssetType.Folder })
      ])
    );

    await expect(projectConfig.moveContent(4, 3)).resolves.toMatchObject({
      id: 4,
      parentId: 3,
      type: AssetType.Folder
    });
    expect(projectConfig.content.find((item) => item.id === 5)).toMatchObject({ type: AssetType.Folder });
    await expect(projectConfig.addFolder('Variants', 4)).resolves.toMatchObject({
      parentId: 4,
      type: AssetType.Folder
    });
    await expect(projectConfig.moveContent(4, 2)).resolves.toMatchObject({
      id: 4,
      parentId: 2,
      type: AssetType.Folder
    });
    expect(projectConfig.content.find((item) => item.id === 5)).toMatchObject({ type: AssetType.Folder });
  });

  test('renames bundle folders and texture atlases while enforcing sibling names', async () => {
    projectPath = await mkdtemp(path.join(tmpdir(), 'manticore-project-'));
    await mkdir(path.join(projectPath, 'src'));
    await writeFile(
      path.join(projectPath, 'src', 'config.json'),
      JSON.stringify({
        content: [
          { data: null, id: 1, name: '', parentId: 0, type: 1, version: 0 },
          { data: null, id: 2, name: 'default_bundle', parentId: 1, type: 2, version: 0 },
          { data: null, id: 3, name: 'Sprites', parentId: 2, type: 3, version: 0 },
          { data: null, id: 4, name: 'Characters', parentId: 3, type: 5, version: 0 },
          { data: null, id: 5, name: 'UI', parentId: 3, type: 5, version: 0 }
        ],
        name: 'Project',
        version: 0
      })
    );
    const projectConfig = await ProjectConfigProxy.load(projectPath);

    await expect(projectConfig.renameBundleFolder(3, 'Images')).resolves.toMatchObject({ id: 3, name: 'Images' });
    await expect(projectConfig.renameTextureAtlas(4, 'UI')).rejects.toThrow('A sibling with this name already exists.');
    await expect(projectConfig.renameTextureAtlas(4, 'Characters HD')).resolves.toMatchObject({
      id: 4,
      name: 'Characters HD'
    });
  });
});
