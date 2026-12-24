/** Shared editor stores, actions and React hooks. */
// Style Store - Font, Fill, Stroke, Shadow, Gradient configuration
export {
  addFont,
  addGradientColor,
  FillType,
  getOpentype,
  type GradientData,
  type GradientPaletteItem,
  GradientType,
  type PatternTextureData,
  type Repetition,
  resetStyleStore,
  setCompositFont,
  setFillType,
  setFontSizeRange,
  setGlobalXAdvance,
  setGlobalXOffset,
  setGlobalYOffset,
  setGradientAngle,
  setGradientType,
  setInnerShadowOffset,
  setPatternImage,
  setPatternRepetition,
  setPatternScale,
  setShadowOffset,
  setStrokeFillType,
  setStrokeGradientType,
  setUseInnerShadow,
  setUseShadow,
  setUseStroke,
  styleStore$,
  updateGradientPalette,
} from './stores/styleStore'

// Layout Store - Packing configuration
export {
  layoutStore$,
  setPackSize,
} from './stores/layoutStore'

// UI Store - Editor UI state
export {
  clearSelection,
  setIsDarkBg,
  setPackFailed,
  setPreviewText,
  setPreviewTransform,
  setSelectLetter,
  setShowBaselines,
  setTransform,
  uiStore$,
} from './stores/uiStore'

// Glyph Store
export {
  getPackCanvases,
  glyphStore$,
  setPackCanvases,
  setPackingState,
} from './glyphStore'

// Project Store
export {
  isInitializing,
  projectStore$,
  setGlyphGroups,
  setInitializing,
} from './projectStore'

// Glyph groups
export { addGlyphGroup, applyGlyphGroup, removeGlyphGroup } from './actions/glyphGroupActions'
export { CHARSET_PRESETS, type GlyphGroup, MAX_ADDITIONAL_CHARSETS } from './glyphGroups'

// React hooks
export {
  useCurrentProject,
  useFontBaselines,
  useFontResources,
  useFontSize,
  useGlobalAdjustMetric,
  useGlyphDataVersion,
  useGlyphForLetter,
  useGlyphGroups,
  useGlyphKerning,
  useGradientPresets,
  useImageGlyph,
  useImageGlyphs,
  useIsDarkBg,
  useIsPacking,
  useIsRenderingGlyphs,
  useLayout,
  useOutputFont,
  usePackFailed,
  usePreviewRevision,
  usePreviewScale,
  usePreviewText,
  usePreviewTransform,
  useScale,
  useSelectLetter,
  useShowBaselines,
  useUiTransform,
} from './hooks'

// Gradient Preset Store
export {
  deleteGradientPreset,
  saveGradientPreset,
} from './stores/gradientPresetStore'

// ============================================================================
// Actions (Business Logic)
// ============================================================================

// Packing Actions
export { packStyle } from './actions/packingActions'

// Glyph Actions
export {
  addImages,
  applyImageGlyphConfig,
  clearAllImageGlyphs,
  ensureImageGlyphCharacters,
  findImageGlyphIndex,
  type ImageGlyphConfig,
  removeImage,
  setGlyphAdjustMetric,
  setImageGlyphAdjustMetric,
  setKerning,
  setText,
} from './actions/glyphActions'

// Project Actions
export {
  cleanupListeners,
  getExportProjectData,
  initializeProject,
  setupAutoRunListeners,
} from './actions/projectActions'

// ============================================================================
// Persistence (Serialization/Deserialization)
// ============================================================================

export { serializeProject } from './persistence'
