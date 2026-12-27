import { type EffectAction, type Effects, updateEffects } from './effects';
import type { GroupAction, GroupPatch, ImageAction, ImagePatch } from './glyph-drafts';
import type { EditorPhase, FontDraft, FontFieldChange } from './types';
import { INITIAL_WORKSPACE, type WorkspaceAction, workspaceReducer } from './work-space/reducer';

export type EditState = {
  groupDrafts: ReadonlyMap<string, GroupPatch>;
  imageDrafts: ReadonlyMap<string, ImagePatch>;
  effects: Effects | null;
  workspace: typeof INITIAL_WORKSPACE;
  error: string | null;
  phase: EditorPhase;
  fontDraft: FontDraft | null;
  focusGroup: string | null;
};

export type EditAction =
  | GroupAction
  | ImageAction
  | WorkspaceAction
  | EffectAction
  | { type: 'loaded'; fontDraft: FontDraft; effects: Effects | null }
  | { type: 'changeFont'; change: FontFieldChange }
  | { type: 'applyFont' }
  | { type: 'focusGroup'; name: string }
  | { type: 'ready' }
  | { type: 'save' }
  | { type: 'error'; message: string };

export const INITIAL_STATE: EditState = {
  groupDrafts: new Map(),
  imageDrafts: new Map(),
  effects: null,
  workspace: INITIAL_WORKSPACE,
  phase: 'loading',
  error: null,
  fontDraft: null,
  focusGroup: null
};

function updateFont(draft: FontDraft, [value, id]: FontFieldChange): FontDraft {
  const next = { ...draft, dirty: true };
  switch (id) {
    case 'fontSize':
      return { ...next, size: value, sizeRange: [value, value] };
    case 'minSize':
      return { ...next, sizeRange: [value, draft.sizeRange[1]] };
    case 'maxSize':
      return { ...next, sizeRange: [draft.sizeRange[0], value] };
    case 'lineHeight':
      return { ...next, lineHeight: value };
    case 'variationSettings':
      return { ...next, variationSettings: value };
    case 'composit':
      return { ...next, composit: value };
  }
}

export function editReducer(state: EditState, action: EditAction): EditState {
  switch (action.type) {
    case 'loaded':
      return { ...state, phase: 'ready', fontDraft: action.fontDraft, effects: action.effects };
    case 'changeGroup':
    case 'clearGroup': {
      const groupDrafts = new Map(state.groupDrafts);
      if (action.type === 'clearGroup') groupDrafts.delete(action.name);
      else groupDrafts.set(action.name, { ...groupDrafts.get(action.name), ...action.patch });
      return { ...state, groupDrafts };
    }
    case 'changeImage':
    case 'clearImage': {
      const imageDrafts = new Map(state.imageDrafts);
      if (action.type === 'clearImage') imageDrafts.delete(action.uid);
      else imageDrafts.set(action.uid, { ...imageDrafts.get(action.uid), ...action.patch });
      return { ...state, imageDrafts };
    }
    case 'changeFill':
    case 'changeStroke':
    case 'changeShadow':
    case 'enableEffect':
    case 'applyEffect':
      return state.effects ? { ...state, effects: updateEffects(state.effects, action) } : state;
    case 'changeFont':
      return state.fontDraft ? { ...state, fontDraft: updateFont(state.fontDraft, action.change) } : state;
    case 'applyFont':
      return state.fontDraft ? { ...state, fontDraft: { ...state.fontDraft, dirty: false } } : state;
    case 'focusGroup':
      return { ...state, focusGroup: action.name };
    case 'ready':
      return { ...state, phase: 'ready' };
    case 'save':
      return { ...state, phase: 'saving', error: null };
    case 'error':
      return { ...state, error: action.message, phase: state.phase === 'loading' ? 'failed' : 'ready' };
  }
  return { ...state, workspace: workspaceReducer(state.workspace, action) };
}
