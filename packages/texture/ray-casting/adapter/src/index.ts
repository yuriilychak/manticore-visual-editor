const WASM_URL = new URL('../../../../../wasm/ray-casting-algo.wasm', import.meta.url);

export type Point = { x: number; y: number };
export type PointLocation = 'boundary' | 'inside' | 'outside';

type WasmExports = {
  memory: WebAssembly.Memory;
  __wbindgen_externrefs: WebAssembly.Table;
  __wbindgen_free(pointer: number, size: number, align: number): void;
  __wbindgen_malloc(size: number, align: number): number;
  __wbindgen_start(): void;
  locate_point(pointer: number, length: number, x: number, y: number): number;
};

/** WASM-backed point-in-polygon classifier. */
export class RayCasting {
  readonly #wasm: WasmExports;
  #points: Int16Array | null = null;

  private constructor(wasm: WasmExports) {
    this.#wasm = wasm;
  }

  static async create(binary?: BufferSource): Promise<RayCasting> {
    const wasmBinary = binary ?? await (await fetch(WASM_URL)).arrayBuffer();
    let wasm: WasmExports;
    const { instance } = await WebAssembly.instantiate(wasmBinary, {
      './ray_casting_algo_bg.js': {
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
    return new RayCasting(wasm);
  }

  locatePoint(polygon: readonly Point[], point: Point): PointLocation {
    const values = Int16Array.from(polygon.flatMap(({ x, y }) => [x, y]));
    const [x, y] = Int16Array.of(point.x, point.y);
    const pointer = this.#wasm.__wbindgen_malloc(values.byteLength, 2);
    this.#memory().set(values, pointer / Int16Array.BYTES_PER_ELEMENT);
    const result = this.#wasm.locate_point(pointer, values.length, x, y);
    return result === 2 ? 'boundary' : result === 1 ? 'inside' : 'outside';
  }

  #memory() {
    const buffer = this.#wasm.memory.buffer;
    if (!this.#points || this.#points.buffer !== buffer) this.#points = new Int16Array(buffer);
    return this.#points;
  }
}
