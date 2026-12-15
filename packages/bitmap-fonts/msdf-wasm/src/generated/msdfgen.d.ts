/* tslint:disable */
/* eslint-disable */

export class Msdfgen {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * `[emSize, ascender, descender, lineHeight, underlineY, underlineThickness]`.
     */
    font_metrics(): Float64Array;
    /**
     * Produces top-down RGBA pixels. Numeric options intentionally mirror the
     * original C API so the TypeScript layer remains responsible for enums.
     */
    generate(unicode: number, field_type: number, width: number, height: number, range_value: number, scale_x: number, scale_y: number, translate_x: number, translate_y: number, angle_threshold: number, coloring_strategy: number, seed: number, overlap_support: boolean, error_correction_mode: number, scanline_pass: boolean, fill_rule: number): Uint8Array;
    /**
     * `[advance, left, bottom, right, top]`; an empty array means the codepoint
     * is absent from the font. Whitespace has valid advance and zero bounds.
     */
    glyph_info(unicode: number): Float64Array;
    /**
     * Validates and retains a TTF/OTF font. All geometry uses em-normalized
     * coordinates, matching the previous FreeType-backed C++ wrapper.
     */
    constructor(font_data: Uint8Array | number[]);
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_msdfgen_free: (a: number, b: number) => void;
    readonly msdfgen_font_metrics: (a: number) => any;
    readonly msdfgen_generate: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number) => any;
    readonly msdfgen_glyph_info: (a: number, b: number) => any;
    readonly msdfgen_new: (a: number, b: number) => [number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
