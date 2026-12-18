import { afterEach, expect, test } from '@jest/globals';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createProject, createProjectBitmapFont, deleteProjectContent, loadProjectBitmapFontData, saveProjectBitmapFontData } from '../project';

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
  await saveProjectBitmapFontData(projectPath, first.id, new Uint8Array([1, 2, 3]));
  expect(new Uint8Array((await loadProjectBitmapFontData(projectPath, first.id))!)).toEqual(new Uint8Array([1, 2, 3]));
  expect(await loadProjectBitmapFontData(projectPath, second.id)).toBeNull();
  await deleteProjectContent(projectPath, [first.id]);
  await expect(loadProjectBitmapFontData(projectPath, first.id)).rejects.toThrow('Bitmap font is not in the project.');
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
});
