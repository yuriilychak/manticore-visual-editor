import { afterEach, expect, test } from '@jest/globals';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createProject, createProjectBitmapFont, deleteProjectContent, loadProjectBitmapFontData, loadProjectBitmapFontStatus, markProjectBitmapFontGenerated, saveProjectBitmapFontData, saveProjectBitmapFontGeneration } from '../project';

let projectPath = '';
let tempRoot = '';
afterEach(async () => {
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
});

test('saves bitmap font editor data per asset and removes it with the asset', async () => {
  tempRoot = await mkdtemp(path.join(tmpdir(), 'manticore-bitmap-font-'));
  projectPath = path.join(tempRoot, 'Example');
  await createProject(projectPath, 'Example');
  const first = await createProjectBitmapFont(projectPath, 2, 'First');
  const second = await createProjectBitmapFont(projectPath, 2, 'Second');
  expect(await loadProjectBitmapFontData(projectPath, first.id)).toBeNull();
  expect(await loadProjectBitmapFontStatus(projectPath, first.id)).toEqual({ hasProject: false, projectVersion: 0, generatedVersion: null });
  await saveProjectBitmapFontData(projectPath, first.id, new Uint8Array([1, 2, 3]));
  expect(await readFile(path.join(projectPath, 'src', 'assets', String(first.id).padStart(5, '0'), 'project.mbfp'))).toEqual(Buffer.from([1, 2, 3]));
  expect(new Uint8Array((await loadProjectBitmapFontData(projectPath, first.id))!)).toEqual(new Uint8Array([1, 2, 3]));
  expect(await loadProjectBitmapFontStatus(projectPath, first.id)).toEqual({ hasProject: true, projectVersion: 1, generatedVersion: null });
  await markProjectBitmapFontGenerated(projectPath, first.id, 1);
  expect(await loadProjectBitmapFontStatus(projectPath, first.id)).toEqual({ hasProject: true, projectVersion: 1, generatedVersion: 1 });
  await saveProjectBitmapFontData(projectPath, first.id, new Uint8Array([4]));
  expect(await loadProjectBitmapFontStatus(projectPath, first.id)).toEqual({ hasProject: true, projectVersion: 2, generatedVersion: 1 });
  await saveProjectBitmapFontData(projectPath, first.id, new Uint8Array([4]));
  expect(await loadProjectBitmapFontStatus(projectPath, first.id)).toEqual({ hasProject: true, projectVersion: 2, generatedVersion: 1 });
  expect(await loadProjectBitmapFontData(projectPath, second.id)).toBeNull();
  await deleteProjectContent(projectPath, [first.id]);
  await expect(loadProjectBitmapFontData(projectPath, first.id)).rejects.toThrow('Bitmap font is not in the project.');
});

test('reports an unsupported legacy bitmap font project instead of treating it as empty', async () => {
  tempRoot = await mkdtemp(path.join(tmpdir(), 'manticore-bitmap-font-'));
  projectPath = path.join(tempRoot, 'Example');
  await createProject(projectPath, 'Example');
  const font = await createProjectBitmapFont(projectPath, 2, 'Legacy');
  const assetPath = path.join(projectPath, 'src', 'assets', String(font.id).padStart(5, '0'));
  await mkdir(assetPath, { recursive: true });
  await writeFile(path.join(assetPath, 'project.sbf'), new Uint8Array([1]));
  await expect(loadProjectBitmapFontData(projectPath, font.id)).rejects.toThrow('unsupported legacy');
});

test('saves original image glyph files and removes deleted images on the next save', async () => {
  tempRoot = await mkdtemp(path.join(tmpdir(), 'manticore-bitmap-font-'));
  projectPath = path.join(tempRoot, 'Example');
  await createProject(projectPath, 'Example');
  const font = await createProjectBitmapFont(projectPath, 2, 'Images');
  const imagePath = path.join(projectPath, 'src', 'assets', String(font.id).padStart(5, '0'), 'image-glyphs');
  const first = new Uint8Array([1, 2, 3]);
  const second = new Uint8Array([4, 5, 6]);

  await saveProjectBitmapFontData(projectPath, font.id, new Uint8Array([9]), [
    { fileName: 'first.png', buffer: first },
    { fileName: 'second.png', buffer: second }
  ]);
  expect(await readdir(imagePath)).toEqual(['00000-first.png', '00001-second.png']);
  expect(await readFile(path.join(imagePath, '00000-first.png'))).toEqual(Buffer.from(first));

  await saveProjectBitmapFontData(projectPath, font.id, new Uint8Array([8]), [
    { fileName: 'second.png', buffer: second }
  ]);
  expect(await readdir(imagePath)).toEqual(['00000-second.png']);
  expect(await readFile(path.join(imagePath, '00000-second.png'))).toEqual(Buffer.from(second));
  expect(await loadProjectBitmapFontStatus(projectPath, font.id)).toEqual({ hasProject: true, projectVersion: 2, generatedVersion: null });
});

test('commits a complete runtime generation for the saved project version', async () => {
  tempRoot = await mkdtemp(path.join(tmpdir(), 'manticore-bitmap-font-'));
  projectPath = path.join(tempRoot, 'Example');
  await createProject(projectPath, 'Example');
  const font = await createProjectBitmapFont(projectPath, 2, 'Runtime');
  await saveProjectBitmapFontData(projectPath, font.id, new Uint8Array([1]));
  const files = ['font.mbf', 'font.png', 'font.dxt5', 'font.etc2'].map((name) => ({ name, data: new Uint8Array([7]) }));
  expect(await saveProjectBitmapFontGeneration(projectPath, font.id, 1, files)).toEqual({ hasProject: true, projectVersion: 1, generatedVersion: 1 });
  const generated = path.join(projectPath, 'src', 'assets', String(font.id).padStart(5, '0'), 'generated');
  expect(await readdir(generated)).toEqual(['font.dxt5', 'font.etc2', 'font.mbf', 'font.png']);
  await saveProjectBitmapFontData(projectPath, font.id, new Uint8Array([2]));
  await expect(saveProjectBitmapFontGeneration(projectPath, font.id, 1, files)).rejects.toThrow('changed during generation');
  expect(await readFile(path.join(generated, 'font.mbf'))).toEqual(Buffer.from([7]));
  expect(await loadProjectBitmapFontStatus(projectPath, font.id)).toEqual({ hasProject: true, projectVersion: 2, generatedVersion: 1 });
});
