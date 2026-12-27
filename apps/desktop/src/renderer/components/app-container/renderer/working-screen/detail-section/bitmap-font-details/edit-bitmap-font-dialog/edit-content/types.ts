import type { Dispatch, SyntheticEvent } from 'react';

import type { SIDEBAR_SECTIONS } from './constants';
import type { GroupAction, GroupPatch } from './glyph-drafts';
import type { GlyphGroup } from './store/glyph-groups';
import type { FontResource } from './store/style-store';

export type EditorPhase = 'loading' | 'ready' | 'saving' | 'failed';

export type SidebarId = keyof typeof SIDEBAR_SECTIONS;
export type SidebarSectionId<Bar extends SidebarId = SidebarId> = (typeof SIDEBAR_SECTIONS)[Bar][number];

export type SectionId = SidebarId | SidebarSectionId | 'imageGlyphList' | 'preview';

export type SectionProps = { phase: EditorPhase };

export type FieldProps<T, Id extends string> = {
  id: Id;
  value: T;
  onChange: (value: T, id: Id) => void;
};

export type FontDraft = {
  size: number;
  lineHeight: number;
  sizeRange: [number, number];
  composit: boolean;
  variationSettings: Record<string, number>;
  dirty: boolean;
};

export type FontFieldChange =
  | [value: number, id: 'fontSize' | 'lineHeight' | 'minSize' | 'maxSize']
  | [value: boolean, id: 'composit']
  | [value: Record<string, number>, id: 'variationSettings'];

export type FontConfigProps = {
  draft: FontDraft;
  font: FontResource | undefined;
  onChange: (...change: FontFieldChange) => void;
  onApply: () => void;
};

export type GlyphFont = Pick<FontResource, 'family' | 'sourceIndex' | 'sourceName'>;

export type GlyphsProps = {
  drafts: ReadonlyMap<string, GroupPatch>;
  dispatch: Dispatch<GroupAction>;
  groups: GlyphGroup[];
  names: string[];
  fonts: readonly GlyphFont[];
  atCharsetLimit: boolean;
  focusGroup: string | null;
  getOptionDisabled: () => boolean;
  onChange: (event: SyntheticEvent, selected: string[]) => void;
};
