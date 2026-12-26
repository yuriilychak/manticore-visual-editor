import { expect, jest, test } from '@jest/globals';
import { createPreviewRenderer } from '@snowb/export-core/compositor-wasm';

import { FontJobs } from '../../fontJobs';

jest.mock('@snowb/export-core/compositor-wasm', () => ({
  createPreviewRenderer: jest.fn(),
  extractSourceKerning: jest.fn(async () => [])
}));

jest.mock('@snowb/font-core', () => ({ FontkitFontAdapter: { create: jest.fn(() => ({})) } }));
jest.mock('@snowb/browser-core', () => ({ registerWorkerFace: jest.fn() }));

function renderer() {
  return {
    scratchByteLength: 0,
    dispose: jest.fn(),
    render: jest.fn<FontJobs['preview']>(() => ({ width: 1, height: 1, pixels: new Uint8ClampedArray(4) }))
  };
}

test('each worker replaces and disposes only its own preview renderer', async () => {
  const first = new FontJobs();
  const second = new FontJobs();
  const source = { directory: new Uint8Array(), pages: [] };
  const request = {
    level: 0,
    scale: 1,
    drawYOffset: 0,
    layout: { width: 1, height: 1, xOffset: 0, yOffset: 0, list: [] }
  };
  const original = renderer();
  const other = renderer();
  const replacement = renderer();
  jest
    .mocked(createPreviewRenderer)
    .mockResolvedValueOnce(original)
    .mockResolvedValueOnce(other)
    .mockResolvedValueOnce(replacement);

  await first.run('previewSource', source);
  await second.run('previewSource', source);
  await first.run('previewSource', source);
  expect(original.dispose).toHaveBeenCalledTimes(1);
  first.run('preview', request);
  expect(replacement.render).toHaveBeenCalledWith(request);
  first.dispose();
  expect(replacement.dispose).toHaveBeenCalledTimes(1);
  expect(() => first.run('preview', request)).toThrow('Missing font preview snapshot');
  expect(other.dispose).not.toHaveBeenCalled();
  second.run('preview', request);
  expect(other.render).toHaveBeenCalledWith(request);
  second.dispose();
});

test('font registrations belong to one worker and survive preview changes until disposal', async () => {
  const jobs = new FontJobs();
  const other = new FontJobs();
  const group = { id: 0, text: 'AV', size: 24, start: 0, end: 2 };
  await jobs.run('register', { id: 0, family: 'Fixture', bytes: new ArrayBuffer(1) });
  await expect(other.run('kerning', group)).rejects.toThrow('Unregistered kerning source');
  jest.mocked(createPreviewRenderer).mockResolvedValueOnce(renderer());
  await jobs.run('previewSource', { directory: new Uint8Array(), pages: [] });
  await expect(jobs.run('kerning', group)).resolves.toEqual({ pairs: [] });
  jobs.dispose();
  await expect(jobs.run('kerning', group)).rejects.toThrow('Unregistered kerning source');
});
