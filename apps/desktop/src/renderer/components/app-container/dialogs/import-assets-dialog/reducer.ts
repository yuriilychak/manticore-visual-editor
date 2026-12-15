import type { ImportDialogAction, ImportDialogState } from './types';

export const createInitialState = (selectedBundleId: number): ImportDialogState => ({
  filePaths: [],
  previewUrls: {},
  importProgress: { completed: 0, total: 0 },
  isSelectingFiles: false,
  isSubmitting: false,
  processingPreviewPaths: new Set(),
  query: '',
  selectedBundleId
});

export const importDialogReducer = (state: ImportDialogState, action: ImportDialogAction): ImportDialogState => {
  switch (action.type) {
  case 'files-added':
    return { ...state, filePaths: Array.from(new Set([...state.filePaths, ...action.payload.filePaths])) };
  case 'file-removed': {
    const previewUrls = { ...state.previewUrls };
    const processingPreviewPaths = new Set(state.processingPreviewPaths);
    delete previewUrls[action.payload.filePath];
    processingPreviewPaths.delete(action.payload.filePath);
    return {
      ...state,
      filePaths: state.filePaths.filter((filePath) => filePath !== action.payload.filePath),
      previewUrls,
      processingPreviewPaths
    };
  }
  case 'previews-processing-started': {
    const processingPreviewPaths = new Set(state.processingPreviewPaths);
    action.payload.filePaths.forEach((filePath) => processingPreviewPaths.add(filePath));
    return { ...state, processingPreviewPaths };
  }
  case 'previews-processing-finished': {
    const processingPreviewPaths = new Set(state.processingPreviewPaths);
    action.payload.filePaths.forEach((filePath) => processingPreviewPaths.delete(filePath));
    return { ...state, processingPreviewPaths };
  }
  case 'previews-added':
    return { ...state, previewUrls: { ...state.previewUrls, ...action.payload.previewUrls } };
  case 'query-changed':
    return { ...state, query: action.payload.query };
  case 'selection-started':
    return { ...state, isSelectingFiles: true };
  case 'selection-finished':
    return { ...state, isSelectingFiles: false };
  case 'session-reset':
    return createInitialState(action.payload.bundleId);
  case 'submission-started':
    return { ...state, importProgress: { completed: 0, total: action.payload.total }, isSubmitting: true };
  case 'submission-progressed':
    return { ...state, importProgress: { completed: action.payload.completed, total: action.payload.total } };
  case 'submission-finished':
    return { ...state, isSubmitting: false };
  case 'bundle-selected':
    return { ...state, selectedBundleId: action.payload.bundleId };
  }
};
