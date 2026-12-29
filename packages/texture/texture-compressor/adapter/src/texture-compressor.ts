import { compressTexture } from './kernel';
import { initSync } from './wasm_glue';
import type {
    TextureCompressionFormat,
    TextureCompressionOptions,
    TextureCompressionResult,
    TextureCompressorOptions,
} from './types';

interface WorkerSlot {
    worker: Worker;
    pending: Map<number, { resolve: (data: Uint8Array) => void; reject: (error: Error) => void }>;
}

/**
 * Parallel ETC2/BC3 compressor. Straight RGBA is the default. The caller owns
 * alpha conversion and the compressor leaves source pixels unchanged.
 */
export class TextureCompressor {
    private constructor(private readonly wasmBinary: ArrayBuffer, private readonly workerSource: TextureCompressorOptions['workerSource'], private readonly requestedWorkers?: number) {}

    static async create(options: TextureCompressorOptions): Promise<TextureCompressor> {
        if ((options.wasmBinary == null) === (options.wasmUrl == null)) {
            throw new Error('TextureCompressor.create requires exactly one of wasmBinary or wasmUrl');
        }
        const wasmBinary = options.wasmBinary ?? await (await fetch(options.wasmUrl as RequestInfo)).arrayBuffer();
        initSync(wasmBinary);
        return new TextureCompressor(wasmBinary, options.workerSource, options.numWorkers);
    }

    async compress(format: TextureCompressionFormat, options: TextureCompressionOptions): Promise<TextureCompressionResult> {
        return compressTexture(format, options, async (blocks, blockSize, formatId, mask) => {
            const availableWorkers = typeof navigator === 'undefined' ? 4 : (navigator.hardwareConcurrency || 4);
            const workerCount = Math.max(1, Math.min(this.requestedWorkers ?? availableWorkers, blocks.byteLength / blockSize || 1));
            const chunks = splitChunks(blocks, blockSize, workerCount);
            return join(await this.compressChunks(chunks, formatId, mask));
        });
    }

    private async compressChunks(chunks: Uint8Array[], format: number, mask: boolean): Promise<Uint8Array[]> {
        const slots = await Promise.all(chunks.map(() => this.createWorker(format)));
        try {
            return await Promise.all(chunks.map((chunk, index) => this.run(slots[index], index, chunk, format, mask)));
        } finally {
            slots.forEach(slot => slot.worker.terminate());
        }
    }

    private createWorker(format: number): Promise<WorkerSlot> {
        const worker = typeof this.workerSource === 'function'
            ? this.workerSource()
            : new Worker(this.workerSource as string | URL, { type: 'module' });
        const slot: WorkerSlot = { worker, pending: new Map() };
        return new Promise((resolve, reject) => {
            worker.onmessage = (event: MessageEvent) => {
                if (event.data.type === 'ready') resolve(slot);
                else if (event.data.type === 'error') reject(new Error(event.data.message));
                else if (event.data.type === 'result') {
                    const pending = slot.pending.get(event.data.id);
                    slot.pending.delete(event.data.id);
                    pending?.resolve(new Uint8Array(event.data.data));
                }
            };
            worker.onerror = event => reject(new Error(event.message));
            const wasmBinary = this.wasmBinary.slice(0);
            worker.postMessage({ type: 'init', format, wasmBinary }, [wasmBinary]);
        });
    }

    private run(slot: WorkerSlot, id: number, chunk: Uint8Array, format: number, mask: boolean): Promise<Uint8Array> {
        return new Promise((resolve, reject) => {
            slot.pending.set(id, { resolve, reject });
            slot.worker.postMessage({ type: 'compress', id, format, mask, chunk }, [chunk.buffer]);
        });
    }


}

/** Create a compressor using this package's bundled worker and WASM binary. */
export function createTextureCompressor(): Promise<TextureCompressor> {
    return TextureCompressor.create({
        wasmUrl: new URL('../../../../../wasm/texture-compressor-algo.wasm', import.meta.url),
        workerSource: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
    });
}

function splitChunks(data: Uint8Array, blockSize: number, count: number): Uint8Array[] {
    const total = data.byteLength / blockSize;
    return Array.from({ length: count }, (_, index) => {
        const start = Math.floor(total * index / count) * blockSize;
        const end = Math.floor(total * (index + 1) / count) * blockSize;
        return data.slice(start, end);
    }).filter(chunk => chunk.byteLength > 0);
}

function join(chunks: Uint8Array[]): Uint8Array {
    const result = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.byteLength, 0));
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
    return result;
}
