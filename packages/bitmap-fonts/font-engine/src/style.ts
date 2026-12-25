/** Editor style data shared by the store and project files. */

// ============================================================================
// Enums
// ============================================================================

export enum FillType {
  SOLID = 0,
  GRADIENT = 1,
  IMAGE = 2
}

export enum GradientType {
  LINEAR = 0,
  RADIAL = 1
}

// ============================================================================
// Gradient
// ============================================================================

export interface GradientColor {
  offset: number;
  color: string;
}

export interface GradientPaletteItem extends GradientColor {
  id: number;
}

// ============================================================================
// Pattern Texture
// ============================================================================

export type Repetition = 'repeat' | 'repeat-x' | 'repeat-y' | 'no-repeat';

export interface PatternTextureData {
  scale: number;
  buffer: ArrayBuffer;
  src: string;
  repetition: Repetition;
}

// ============================================================================
// Gradient Data
// ============================================================================

export interface GradientData {
  type: GradientType;
  angle: number;
  palette: GradientPaletteItem[];
}

// ============================================================================
// Fill
// ============================================================================

/** Full fill data for store/persistence */
export interface FillData {
  type: FillType;
  color: string;
  gradient: GradientData;
  patternTexture: PatternTextureData;
}

// ============================================================================
// Stroke
// ============================================================================

/** Full stroke data including storage fields */
export interface StrokeData extends FillData {
  width: number;
  scaleWithFont: boolean;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  strokeType: 0;
}

// ============================================================================
// Shadow
// ============================================================================

export interface ShadowData {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  scaleWithFont: boolean;
}

// ============================================================================
// Metric
// ============================================================================

export interface MetricData {
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}
