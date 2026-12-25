import { expect, test } from '@jest/globals';

import { characterChunks } from '../../fontChunks';

test('balances Unicode scalars across slots and subdivides large canvases without reordering', () => {
  const letters = Array.from(' 𐊀abc');
  expect(characterChunks([], 24, 2)).toEqual([]);
  expect(characterChunks(letters, 24, 2)).toEqual([
    { letters, start: 0, end: 2 },
    { letters, start: 2, end: 5 }
  ]);
  const large = characterChunks(letters, 600, 2);
  expect(large).toHaveLength(5);
  expect(large.flatMap(({ letters, start, end }) => letters.slice(start, end))).toEqual(letters);
});
