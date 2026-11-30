export enum AssetType {
  None = -1,
  Project = 0,
  ProjectFolder = 1,
  Bundle = 2,
  BundleFolder = 3,
  Image = 4,
  TextureAtlas = 5,
  Font = 6,
  /** A folder whose contents belong to a texture atlas. */
  AtlasFolder = 7
}
