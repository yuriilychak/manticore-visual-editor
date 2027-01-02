import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test } from '@jest/globals';

import { createProject, loadProjectSpritesheets, saveProjectSpritesheets } from '../project';

describe('project spritesheets', () => {
  let projectPath = '';

  afterEach(async () => {
    if (projectPath) await rm(projectPath, { force: true, recursive: true });
  });

  test('saves spritesheets to disk and loads them again', async () => {
    projectPath = path.join(await mkdtemp(path.join(tmpdir(), 'manticore-spritesheets-')), 'Example');
    await createProject(projectPath, 'Example');
    const spritesheets = {
      characters: {
        Hero: {
          height: 32,
          id: 1,
          skins: {
            Default: {
              animations: {
                Idle: {
                  fps: 12,
                  frames: [{ id: 4, offsetX: 0, offsetY: 1, spriteId: 7 }],
                  id: 3,
                  offsetX: 2,
                  offsetY: 3
                }
              },
              id: 2
            }
          },
          width: 16
        }
      }
    };

    for (const [key, name] of [
      ['Hero', 'x'.repeat(33)],
      ['Default', 'Skín'],
      ['Idle', 'Idle\n'],
      ['Idle', 'Id\ble'],
      ['Idle', '']
    ]) {
      const invalid = JSON.parse(JSON.stringify(spritesheets).replace(`"${key}"`, JSON.stringify(name)));
      await expect(saveProjectSpritesheets(projectPath, invalid)).rejects.toThrow('printable ASCII');
      await expect(loadProjectSpritesheets(projectPath)).resolves.toEqual({ characters: {} });
    }

    await saveProjectSpritesheets(projectPath, spritesheets);

    await expect(loadProjectSpritesheets(projectPath)).resolves.toEqual(spritesheets);
    await expect(readFile(path.join(projectPath, 'src', 'spritesheets.json'), 'utf8')).resolves.toBe(
      `${JSON.stringify(spritesheets, null, 2)}\n`
    );
  });

  test('returns an empty configuration before spritesheets have been saved', async () => {
    projectPath = path.join(await mkdtemp(path.join(tmpdir(), 'manticore-spritesheets-')), 'Example');
    await createProject(projectPath, 'Example');

    await expect(loadProjectSpritesheets(projectPath)).resolves.toEqual({ characters: {} });
  });
});
