import type { GlyphGroup } from './types';

export type { GlyphGroup } from './types';

export const getOwnAtlasGroups = (groups: GlyphGroup[]): GlyphGroup[] =>
  groups.filter((group) => group.name !== 'Latin' && group.useOwnAtlas);

export const getAtlasNames = (groups: GlyphGroup[]): string[] => [
  'Latin',
  ...getOwnAtlasGroups(groups).map((group) => group.name)
];

export function getAtlasPageByLetter(groups: GlyphGroup[]): Map<string, number> {
  const pages = new Map<string, number>();
  getOwnAtlasGroups(groups).forEach((group, index) => {
    for (const letter of group.text) pages.set(letter, index + 1);
  });
  return pages;
}

export const ATLAS_PADDING = 2;
