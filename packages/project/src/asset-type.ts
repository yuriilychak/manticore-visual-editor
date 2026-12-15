export enum AssetType {
  None = -1,
  Project = 0,
  Folder = 1,
  /** @deprecated Use Folder. Kept only for source compatibility. */
  ProjectFolder = Folder,
  Bundle = 2,
  /** @deprecated Legacy manifest value; migrated to Folder when loaded. */
  BundleFolder = 3,
  Image = 4,
  TextureAtlas = 5,
  Font = 6,
  /** @deprecated Legacy manifest value; migrated to Folder when loaded. */
  AtlasFolder = 7,
  BitmapFont = 8
}
