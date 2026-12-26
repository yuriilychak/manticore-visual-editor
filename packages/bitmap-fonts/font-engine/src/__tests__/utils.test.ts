import assert from 'node:assert/strict';
import test from 'node:test';

import { previewGeometry } from '../utils';

test('preview selects a mip from zoom and preserves fractional scale and baseline offsets', () => {
  const source = {
    sizes: [12, 24],
    levels: [],
    selectIndex: (size: number) => (size < 16 ? 0 : 1),
    atlasPixels: [],
    previewDirectory: new Uint8Array()
  };
  const output = { size: 24, lineHeight: 30 };
  const geometry = previewGeometry(source, 15, 1, output);
  assert.equal(geometry.layerScale, 1.25);
  assert.equal(geometry.drawYOffset, 1.875);
  assert.equal(geometry.sizeRatio, 0.625);
  assert.equal(previewGeometry(source, 15, 2, output).levelIndex, 1);
});
