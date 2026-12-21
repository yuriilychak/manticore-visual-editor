/** Unsigned 16-bit rectangle packing in single-threaded Rust/WASM. */
export {
  packAuto,
  packAutoDetailed,
  packRectangles,
  packRectanglesDetailed,
  tryPackAuto,
  type PackOutcome,
  type PackableRectangle,
  type PackedRectangle,
  type PackingProgressCallback,
  type PackingResult,
  type PackRectangle
} from './rectangles';
