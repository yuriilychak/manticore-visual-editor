/** Shared editor stores, actions and React hooks. */
// Style Store - Font, Fill, Stroke, Shadow, Gradient configuration
export {
  styleStore$,
  type GradientData,
  type PatternTextureData,
  type GradientPaletteItem,
  type Repetition,
  FillType,
  GradientType,
  getOpentype,
  addFont,
  setCompositFont,
  setFontSizeRange,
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
  resetStyleStore,
} from './stores/styleStore'

// Layout Store - Packing configuration
export {
  layoutStore$,
  setPackSize,
} from './stores/layoutStore'

// UI Store - Editor UI state
export {
  uiStore$,
  setTransform,
  setPreviewText,
  setIsDarkBg,
  setShowBaselines,
  setPreviewTransform,
  setSelectLetter,
  clearSelection,
  setPackFailed,
} from './stores/uiStore'

// Glyph Store
export {
  glyphStore$,
  setPackingState,
  getPackCanvases,
  setPackCanvases,
} from './glyphStore'

// Project Store
export {
  projectStore$,
  setGlyphGroups,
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
  saveGradientPreset,
  deleteGradientPreset,
} from './stores/gradientPresetStore'

// ============================================================================
// Actions (Business Logic)
// ============================================================================

// Packing Actions
export { packStyle } from './actions/packingActions'

// Glyph Actions
export {
  setText,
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
  initializeProject,
  setupAutoRunListeners,
  cleanupListeners,
  getExportProjectData,
} from './actions/projectActions'

// ============================================================================
// Persistence (Serialization/Deserialization)
// ============================================================================

export { serializeProject } from './persistence'
