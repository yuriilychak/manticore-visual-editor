import { expect, test } from '@jest/globals';

import { characterChunks } from '../fontChunks';

test('balances Unicode scalars across slots and subdivides large canvases without reordering', () => {
  const letters = Array.from(' 𐊀abc');
  expect(characterChunks([], 24)).toEqual([]);
  expect(characterChunks(letters, 24)).toEqual([[' ', '𐊀'], ['a', 'b', 'c']]);
  const large = characterChunks(letters, 600);
  expect(large).toHaveLength(5);
  expect(large.flat()).toEqual(letters);
});
