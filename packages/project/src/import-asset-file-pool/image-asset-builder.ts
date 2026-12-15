import { AssetBuilder } from './asset-builder';

export class ImageAssetBuilder extends AssetBuilder {
  protected validate(): void {
    if (!this.task.imageSettings) throw new Error('Image polygon settings are missing.');
  }

  protected async buildAsset(): Promise<void> {
    await this.writeFile('polygon-settings', Buffer.from(this.task.imageSettings!));
  }
}
