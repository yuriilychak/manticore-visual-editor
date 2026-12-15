/** Stable, UI-independent contracts shared by font, atlas, codec, and export packages. */
export interface AtlasGlyphRect { x: number; y: number; width: number; height: number; page: number }
export interface AtlasPage { width: number; height: number }
export type DistanceFieldType = 'sdf' | 'psdf' | 'msdf' | 'mtsdf'
export { default as builtinGradientPresets } from './gradientPresets.js'
export type { GradientColor, GradientPreset } from './gradientPresets.js'
