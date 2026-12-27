import type { TFunction } from 'i18next';

import type { SectionId } from './types';

export function sectionTitle(t: TFunction, section: SectionId): string {
  return t(`bitmapFont.sections.${section}`);
}
