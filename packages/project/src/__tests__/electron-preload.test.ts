import { expect, test } from '@jest/globals';
import type { IpcRenderer } from 'electron';
import { EventEmitter } from 'node:events';

import { createProjectBridge } from '../electron-preload';

test('native export delivers trailing progress when the invoke response arrives first', async () => {
  const channel = 'project:atlas-progress';
  const emitter = new EventEmitter();
  const events = ['colorMargins', 'png', 'webp'].map((step) => ({ step }));
  let token = '';
  const ipc = Object.assign(emitter, {
    async invoke(_channel: string, _project: string, _request: unknown, id: string) {
      token = id;
      emitter.emit(channel, {}, 'other', events[2]);
      emitter.emit(channel, {}, id, events[0]);
      return { rendered: true, events };
    }
  });
  const api = createProjectBridge(ipc as unknown as IpcRenderer);
  const steps: string[] = [];
  const quad = { width: 32, height: 32, items: [], outdated: false };
  await expect(api.renderSprites!('/open', 3, quad, {}, ({ step }) => steps.push(step))).resolves.toBe(true);
  emitter.emit(channel, {}, token, events[1]);
  expect(steps).toEqual(['colorMargins', 'png', 'webp']);
  expect(emitter.listenerCount(channel)).toBe(0);
});

test('font export delivers the final page even when its stage repeats', async () => {
  const emitter = new EventEmitter();
  const events = [1, 2].map((completed) => ({ step: 'webp', completed }));
  const ipc = Object.assign(emitter, {
    async invoke(_channel: string, _project: string, _request: unknown, id: string) {
      emitter.emit('project:atlas-progress', {}, id, events[0]);
      return { rendered: { generatedVersion: 1 }, events };
    }
  });
  const api = createProjectBridge(ipc as unknown as IpcRenderer);
  const pages: number[] = [];
  const status = await api.saveBitmapFontGeneration('/open', 3, 1, [], [], (event) => pages.push(event.completed));
  expect(status.generatedVersion).toBe(1);
  expect(pages).toEqual([1, 2]);
});
