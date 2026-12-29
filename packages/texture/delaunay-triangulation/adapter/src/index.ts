const WASM_URL = new URL('../../../../../wasm/delaunay-triangulation-algo.wasm', import.meta.url);

export type Point = { x: number; y: number };

type WasmExports = {
  memory: WebAssembly.Memory;
  __wbindgen_externrefs: WebAssembly.Table;
  __wbindgen_free(pointer: number, size: number, align: number): void;
  __wbindgen_malloc(size: number, align: number): number;
  __wbindgen_start(): void;
  triangulate(boundaryPointer: number, boundaryLength: number, interiorPointer: number, interiorLength: number): [number, number];
};

/** WASM-backed Delaunay triangulator for a polygon boundary and its inner points. */
export class DelaunayTriangulation {
  readonly #wasm: WasmExports;
  #intMemory: Int16Array | null = null;
  #uintMemory: Uint32Array | null = null;

  private constructor(wasm: WasmExports) {
    this.#wasm = wasm;
  }

  static async create(binary?: BufferSource): Promise<DelaunayTriangulation> {
    const wasmBinary = binary ?? await (await fetch(WASM_URL)).arrayBuffer();
    let wasm: WasmExports;
    const { instance } = await WebAssembly.instantiate(wasmBinary, {
      './delaunay_triangulation_algo_bg.js': {
        __wbindgen_init_externref_table: () => {
          wasm.__wbindgen_externrefs.set(0, undefined);
          wasm.__wbindgen_externrefs.set(1024, undefined);
          wasm.__wbindgen_externrefs.set(1025, null);
          wasm.__wbindgen_externrefs.set(1026, true);
          wasm.__wbindgen_externrefs.set(1027, false);
        }
      }
    });
    wasm = instance.exports as unknown as WasmExports;
    wasm.__wbindgen_start();
    return new DelaunayTriangulation(wasm);
  }

  triangulate(boundary: readonly Point[], interior: readonly Point[]): Uint32Array {
    const boundaryValues = Int16Array.from(boundary.flatMap(({ x, y }) => [x, y]));
    const interiorValues = Int16Array.from(interior.flatMap(({ x, y }) => [x, y]));
    const boundaryPointer = this.#copyInts(boundaryValues);
    const interiorPointer = this.#copyInts(interiorValues);
    const [pointer, length] = this.#wasm.triangulate(boundaryPointer, boundaryValues.length, interiorPointer, interiorValues.length);
    const triangles = this.#uints().subarray(pointer / Uint32Array.BYTES_PER_ELEMENT, pointer / Uint32Array.BYTES_PER_ELEMENT + length).slice();
    this.#wasm.__wbindgen_free(pointer, length * Uint32Array.BYTES_PER_ELEMENT, 4);
    return triangles;
  }

  #copyInts(values: Int16Array) {
    const pointer = this.#wasm.__wbindgen_malloc(values.byteLength, 2);
    this.#ints().set(values, pointer / Int16Array.BYTES_PER_ELEMENT);
    return pointer;
  }

  #ints() {
    const buffer = this.#wasm.memory.buffer;
    if (!this.#intMemory || this.#intMemory.buffer !== buffer) this.#intMemory = new Int16Array(buffer);
    return this.#intMemory;
  }

  #uints() {
    const buffer = this.#wasm.memory.buffer;
    if (!this.#uintMemory || this.#uintMemory.buffer !== buffer) this.#uintMemory = new Uint32Array(buffer);
    return this.#uintMemory;
  }
}
