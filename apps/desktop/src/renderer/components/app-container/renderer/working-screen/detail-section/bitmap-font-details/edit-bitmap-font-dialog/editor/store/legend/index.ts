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
} from './stores/style-store'

// Layout Store - Packing configuration
export {
  layoutStore$,
  setPackSize,
} from './stores/layout-store'

// Glyph Store
export {
  getPackCanvases,
  glyphStore$,
  setPackCanvases,
  setPackFailed,
  setPackingState,
} from './glyph-store'

// Project Store
export {
  isInitializing,
  projectStore$,
  setGlyphGroups,
  setInitializing,
  setPreviewText,
} from './project-store'

// Glyph groups
export { addGlyphGroup, applyGlyphGroup, removeGlyphGroup } from './actions/glyph-group-actions'
export { CHARSET_PRESETS, type GlyphGroup, MAX_ADDITIONAL_CHARSETS } from './glyph-groups'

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
  useIsPacking,
  useIsRenderingGlyphs,
  useLayout,
  useOutputFont,
  usePackFailed,
  usePreviewRevision,
  usePreviewText,
} from './hooks'

// Gradient Preset Store
export {
  deleteGradientPreset,
  saveGradientPreset,
} from './stores/gradient-preset-store'

// ============================================================================
// Actions (Business Logic)
// ============================================================================

// Packing Actions
export { packStyle } from './actions/packing-actions'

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
} from './actions/glyph-actions'

// Project Actions
export {
  cleanupListeners,
  getExportProjectData,
  initializeProject,
  setupAutoRunListeners,
} from './actions/project-actions'

// ============================================================================
// Persistence (Serialization/Deserialization)
// ============================================================================

export { serializeProject } from './persistence'
