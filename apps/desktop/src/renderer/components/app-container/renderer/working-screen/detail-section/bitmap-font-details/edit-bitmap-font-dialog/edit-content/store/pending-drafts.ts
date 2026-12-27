import { batch } from '@legendapp/state';
import type { Dispatch } from 'react';

import { groupFields, imageFields } from '../glyph-drafts';
import type { EditAction, EditState } from '../reducer';

import { applyImageGlyphConfig } from './actions/glyph-actions';
import { applyGlyphGroup } from './actions/glyph-group-actions';
import { applyPackingBatch } from './actions/packing-actions';
import { applyEffect } from './effect-drafts';
import { applyFontDraft } from './font-draft';
import { glyphStore$ } from './glyph-store';
import { projectStore$ } from './project-store';

export function applyAllDrafts(state: EditState, dispatch: Dispatch<EditAction>): void {
  applyPackingBatch(() =>
    batch(() => {
      if (state.fontDraft?.dirty) {
        applyFontDraft(state.fontDraft);
        dispatch({ type: 'applyFont' });
      }
      if (state.effects) for (const draft of Object.values(state.effects)) applyEffect(draft, dispatch);

      // Applying a charset can normalize text in its siblings. Read the current
      // group before merging each patch, then let images add missing characters.
      for (const { name } of projectStore$.glyphGroups.get()) {
        const group = projectStore$.glyphGroups.get().find((item) => item.name === name);
        if (!group) continue;
        const { draft, canApply } = groupFields(group, state.groupDrafts.get(name));
        if (canApply && applyGlyphGroup(name, draft)) dispatch({ type: 'clearGroup', name });
      }
      glyphStore$.imageGlyphs.get().forEach((glyph, index) => {
        const { draft, canApply } = imageFields(glyph, state.imageDrafts.get(glyph.uid));
        if (!canApply) return;
        applyImageGlyphConfig(index, draft);
        dispatch({ type: 'clearImage', uid: glyph.uid });
      });
    })
  );
}
