import type { Dispatch } from 'react';

import type { ImageGlyphConfig } from './store/actions/glyph-actions';
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from './store/font-size-limits';
import { CHARSET_PRESETS, type GlyphGroup } from './store/glyph-groups';
import type { ImageGlyphData } from './store/types';

export type GroupPatch = Partial<Omit<GlyphGroup, 'name' | 'pendingApply'>>;
export type ImagePatch = Partial<ImageGlyphConfig>;
export type GroupAction =
  { type: 'changeGroup'; name: string; base: GroupPatch; patch: GroupPatch } | { type: 'clearGroup'; name: string };
export type ImageAction =
  { type: 'changeImage'; uid: string; base: ImagePatch; patch: ImagePatch } | { type: 'clearImage'; uid: string };
export type ImageListProps = { drafts: ReadonlyMap<string, ImagePatch>; dispatch: Dispatch<ImageAction> };

// Only edited fields override applied data. Preview metric edits and characters
// added by image glyphs remain visible while other fields are pending.
export function groupFields(group: GlyphGroup, patch?: GroupPatch) {
  const base = {
    ...group,
    text: group.pendingApply && Object.hasOwn(CHARSET_PRESETS, group.name) ? CHARSET_PRESETS[group.name] : group.text
  };
  const draft = { ...base, ...patch };
  const dirty =
    group.pendingApply ||
    draft.text !== group.text ||
    draft.fontSourceIndex !== group.fontSourceIndex ||
    draft.size !== group.size ||
    draft.lineHeight !== group.lineHeight ||
    draft.sharp !== group.sharp ||
    draft.useOwnAtlas !== group.useOwnAtlas;
  const canApply =
    dirty &&
    Number.isFinite(draft.size) &&
    draft.size >= MIN_FONT_SIZE &&
    draft.size <= MAX_FONT_SIZE &&
    Number.isFinite(draft.lineHeight) &&
    draft.lineHeight > 0 &&
    Number.isFinite(draft.sharp);
  return { base, draft, canApply };
}

export function imageFields(glyph: ImageGlyphData, patch?: ImagePatch) {
  const base = {
    letter: glyph.letter,
    selected: glyph.pendingApply || glyph.selected,
    scale: glyph.scale,
    xOffset: glyph.adjustMetric.xOffset,
    yOffset: glyph.adjustMetric.yOffset,
    effectFlags: glyph.effectFlags
  };
  const draft = { ...base, ...patch };
  const dirty =
    glyph.pendingApply ||
    draft.letter !== glyph.letter ||
    draft.selected !== glyph.selected ||
    draft.scale !== glyph.scale ||
    draft.xOffset !== glyph.adjustMetric.xOffset ||
    draft.yOffset !== glyph.adjustMetric.yOffset ||
    draft.effectFlags !== glyph.effectFlags;
  const canApply =
    dirty &&
    Number.isFinite(draft.scale) &&
    draft.scale >= 0.01 &&
    draft.scale <= 10 &&
    Number.isFinite(draft.xOffset) &&
    Number.isFinite(draft.yOffset);
  return { base, draft, canApply };
}
