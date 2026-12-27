import { expect, test } from '@jest/globals';
import { createInstance } from 'i18next';

import en from '../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../public/locales/es.json';

import { SIDEBAR_SECTIONS } from '../constants';
import { sectionTitle } from '../section-title';
import type { SectionId } from '../types';

test.each(['en', 'es'] as const)('every section has a title in %s without fallback', async (lng) => {
  const i18n = createInstance();
  const t = await i18n.init({
    lng,
    fallbackLng: false,
    resources: { en: { translation: en }, es: { translation: es } }
  });
  const ids: SectionId[] = [
    'fontConfig',
    'styleConfig',
    'imageGlyphs',
    'imageGlyphList',
    'preview',
    ...Object.values(SIDEBAR_SECTIONS).flat()
  ];
  const titles = { en, es }[lng].bitmapFont.sections;
  expect(Object.keys(titles).sort()).toEqual([...ids].sort());
  for (const id of ids) expect(sectionTitle(t, id)).toBe(titles[id]);
});
