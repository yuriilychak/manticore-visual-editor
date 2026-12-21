/** Owns the single WASM instance and copies binary rectangle buffers across its memory boundary. */
export default class WasmWrapper {
  #wasm: WebAssembly.Exports | null = null;

  async initBuffer(bytes: BufferSource): Promise<void> {
    const module = await WebAssembly.compile(bytes);
    const namespace = WebAssembly.Module.imports(module)[0]?.module;
    const instance = await WebAssembly.instantiate(module, namespace ? this.#getImports(namespace) : {});
    this.#wasm = instance.exports;
    (this.#wasm.__wbindgen_start as (() => void) | undefined)?.();
  }

  packFixed(input: Uint8Array, size: number, rotate: boolean): Uint8Array {
    return this.#call(input, 'pack_atlas_fixed', size, Number(rotate));
  }

  packAuto(input: Uint8Array): Uint8Array {
    return this.#call(input, 'pack_atlas_auto');
  }

  #call(input: Uint8Array, name: string, ...args: number[]): Uint8Array {
    const wasm = this.#wasm;
    if (!wasm) throw new Error('Atlas WASM is not initialized.');
    const malloc = wasm.__wbindgen_malloc as (length: number, align: number) => number;
    const free = wasm.__wbindgen_free as (pointer: number, length: number, align: number) => void;
    const memory = wasm.memory as WebAssembly.Memory;
    const pointer = malloc(input.length, 1);
    new Uint8Array(memory.buffer, pointer, input.length).set(input);
    const [resultPointer, length] = (
      wasm[name] as (pointer: number, length: number, ...args: number[]) => [number, number]
    )(pointer, input.length, ...args);
    const result = new Uint8Array(memory.buffer, resultPointer, length).slice();
    free(resultPointer, length, 1);
    return result;
  }

  #getImports(namespace: string): WebAssembly.Imports {
    return {
      [namespace]: {
        __wbindgen_init_externref_table: () => {
          const table = this.#wasm?.__wbindgen_externrefs as WebAssembly.Table | undefined;
          if (!table) return;
          const offset = table.grow(4);
          table.set(0, undefined);
          [undefined, null, true, false].forEach((value, index) => table.set(offset + index, value));
        },
        __wbindgen_throw: (pointer: number, length: number) => {
          const memory = this.#wasm!.memory as WebAssembly.Memory;
          throw new Error(new TextDecoder().decode(new Uint8Array(memory.buffer, pointer, length)));
        }
      }
    };
  }
}
