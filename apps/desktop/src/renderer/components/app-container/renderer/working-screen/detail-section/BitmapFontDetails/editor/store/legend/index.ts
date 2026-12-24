/** Shared editor stores, actions and React hooks. */

// Configuration
export { DEBUG_CONFIG, PERFORMANCE_THRESHOLDS } from './config'

// ============================================================================
// New Stores (Full Legend State implementation)
// ============================================================================

// Style Store - Font, Fill, Stroke, Shadow, Gradient configuration
export {
  styleStore$,
  type StyleData,
  type FontData,
  type FillData,
  type StrokeData,
  type ShadowData,
  type GradientData,
  type PatternTextureData,
  type MetricData,
  type FontResource,
  type GradientPaletteItem,
  type StyleStoreState,
  type Repetition,
  type VariationAxis,
  type VariationInstance,
  FillType,
  GradientType,
  getMainFont,
  getMainFamily,
  getFontFamily,
  getOpentype,
  updateBaselines,
  addFont,
  setFontSize,
  setOutputFontSize,
  setCompositFont,
  setOutputLineHeight,
  setFontSizeRange,
  setVariationSettings,
  setFillType,
  setGradientType,
  setGradientAngle,
  addGradientColor,
  updateGradientPalette,
  setPatternImage,
  setPatternRepetition,
  setPatternScale,
  setUseStroke,
  setStrokeFillType,
  setStrokeGradientType,
  setUseShadow,
  setShadowOffset,
  setUseInnerShadow,
  setInnerShadowOffset,
  setGlobalXAdvance,
  setGlobalXOffset,
  setGlobalYOffset,
  initializeStyleStore,
  resetStyleStore,
} from './stores/styleStore'

// Layout Store - Packing configuration
export {
  layoutStore$,
  type LayoutData,
  type LayoutStoreState,
  setPackSize,
  initializeLayoutStore,
} from './stores/layoutStore'

// UI Store - Editor UI state
export {
  uiStore$,
  type UiData,
  type UiStoreState,
  setTransform,
  setPreviewText,
  setIsDarkBg,
  setShowBaselines,
  setPreviewTransform,
  setSelectLetter,
  clearSelection,
  setPackFailed,
  initializeUiStore,
} from './stores/uiStore'

// Workspace Store - Multi-project management
export {
  workspaceStore$,
  type ProjectMeta,
  type WorkspaceData,
  type WorkspaceStoreState,
  addProject,
} from './stores/workspaceStore'

// ============================================================================
// Glyph Store
// ============================================================================

// Types
export type {
  GlyphType,
  GlyphData,
  FontGlyphData,
  ImageGlyphData,
  GlyphInfoUpdate,
  PackingState,
  ProjectState,
  GlyphStoreState,
} from './types'

// Glyph Store
export {
  glyphStore$,
  createFontGlyph,
  createImageGlyph,
  generateImageGlyphUid,
  addGlyph,
  getGlyph,
  findImageGlyph,
  batchUpdateGlyphInfo,
  setPackingState,
  setRenderingState,
  getPackCanvases,
  setPackCanvases,
  getGlyphForLetter,
  getGlyphList,
  resetGlyphStore,
  incrementGlyphDataVersion,
} from './glyphStore'

// Project Store
export {
  projectStore$,
  DEFAULT_PROJECT_TEXT,
  setCurrentProject,
  setProjectText,
  getProjectText,
  setGlyphGroups,
  setPackLastExecuteTime as setPackStart,
  getPackLastExecuteTime as getPackStart,
  setPackTimer,
  getPackTimer,
  clearPackTimer,
  setInitializing,
  isInitializing,
} from './projectStore'

// React Hooks
export {
  useGlyphDataVersion,
  useImageGlyphs,
  useImageGlyph,
  useIsPacking,
  useIsRenderingGlyphs,
  usePreviewRevision,
  useCurrentProject,
  useGlyphGroups,
  useGlyphForLetter,
  useFontBaselines,
  useFontSize,
  useOutputFont,
  useFontResources,
  useGlobalAdjustMetric,
  useLayout,
  useScale,
  usePreviewScale,
  usePreviewText,
  useSelectLetter,
  usePackFailed,
  useIsDarkBg,
  useShowBaselines,
  useUiTransform,
  usePreviewTransform,
  useGlyphKerning,
  useGradientPresets,
} from './hooks'

export { CHARSET_PRESETS, MAX_ADDITIONAL_CHARSETS, type GlyphGroup } from './glyphGroups'
export { addGlyphGroup, applyGlyphGroup, removeGlyphGroup } from './actions/glyphGroupActions'

// Gradient Preset Store
export {
  gradientPresetStore$,
  loadGradientPresets,
  saveGradientPreset,
  deleteGradientPreset,
} from './stores/gradientPresetStore'

// Gradient Preset Types
export type { GradientPreset } from 'src/types/gradientPreset'

// ============================================================================
// Actions (Business Logic)
// ============================================================================

// Packing Actions
export {
  pack,
  packStyle,
  throttlePack,
  cancelAllOperations,
} from './actions/packingActions'

// Glyph Actions
export {
  type ImageFileInfo,
  type KerningUpdate,
  type MetricAdjustment,
  setText,
  syncGlyphsWithTextChange,
  initializeGlyphsFromText,
  ensureSpaceGlyph,
  addImages,
  applyImageGlyphConfig,
  type ImageGlyphConfig,
  ensureImageGlyphCharacters,
  removeImage,
  findImageGlyphIndex,
  setKerning,
  setGlyphAdjustMetric,
  setImageGlyphAdjustMetric,
  clearAllImageGlyphs,
} from './actions/glyphActions'

// Project Actions
export {
  type ProjectInitData,
  initializeProject,
  setupAutoRunListeners,
  cleanupListeners,
  getExportProjectData,
} from './actions/projectActions'

// ============================================================================
// Persistence (Serialization/Deserialization)
// ============================================================================

export {
  serializeProject,
  type SerializableProject,
  deserializeProject,
  initializeImageGlyphSources,
  type DecodedProject,
} from './persistence'

// Re-export Legend State utilities for component usage
export { batch, observable, observe } from '@legendapp/state'
export { Memo, useSelector } from '@legendapp/state/react'
