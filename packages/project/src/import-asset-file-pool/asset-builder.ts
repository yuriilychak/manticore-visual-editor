import * as fs from 'node:fs/promises';
import path from 'node:path';

import type { ImportAssetFileTask } from './types';

/** Shared steps for files written by the import worker. */
export abstract class AssetBuilder {
  readonly #task: ImportAssetFileTask;
  readonly #sourcePath: string;
  #createdAssetDirectory = false;

  constructor(task: ImportAssetFileTask) {
    this.#task = task;
    this.#sourcePath = path.join(task.assetPath, 'source');
  }

  protected get task(): ImportAssetFileTask {
    return this.#task;
  }

  protected get fileExtension(): string {
    return path.extname(this.#task.filePath).toLowerCase();
  }

  async build(): Promise<void> {
    this.validate();
    try {
      await this.createDirectory();
      await this.copySource();
      await this.buildAsset();
    } catch (error) {
      await this.cleanup();
      throw error;
    }
  }

  protected validate(): void {}
  protected abstract buildAsset(): Promise<void>;

  protected async createDirectory(): Promise<void> {
    await fs.mkdir(path.dirname(this.#task.assetPath), { recursive: true });
    await fs.mkdir(this.#task.assetPath, { recursive: false });
    this.#createdAssetDirectory = true;
  }

  protected async copySource(): Promise<void> {
    await fs.copyFile(this.#task.filePath, this.#sourcePath);
  }

  protected async readFile(name: string): Promise<Buffer> {
    return fs.readFile(path.join(this.#task.assetPath, name));
  }

  protected async writeFile(name: string, contents: string | Uint8Array): Promise<void> {
    await fs.writeFile(path.join(this.#task.assetPath, name), contents);
  }

  protected async cleanup(): Promise<void> {
    if (this.#createdAssetDirectory) await fs.rm(this.#task.assetPath, { force: true, recursive: true });
  }
}
