import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { AssetType } from './asset-type';

import { MAX_U16 } from './constants';
import { createProjectContent, isAssetName, isProjectContent } from './content';
import type { ProjectConfig, ProjectContent, ProjectTextureAtlasQuad } from './types';

export class ProjectConfigProxy {
  static async load(projectPath: string): Promise<ProjectConfigProxy> {
    const configPath = path.join(projectPath, 'src', 'config.json');
    const config = JSON.parse(await readFile(configPath, 'utf8')) as {
      content?: unknown;
      name?: unknown;
      version?: unknown;
    };
    const repairedAtlasIds: number[] = [];
    let migratedLegacyFolders = false;
    const rawContent = Array.isArray(config.content)
      ? config.content.map((item) => {
          if (
            typeof item === 'object' &&
            item !== null &&
            ((item as { type?: unknown }).type === AssetType.BundleFolder ||
              (item as { type?: unknown }).type === AssetType.AtlasFolder)
          ) {
            migratedLegacyFolders = true;
            return { ...(item as Record<string, unknown>), type: AssetType.Folder };
          }
          if (isProjectContent(item)) return item;
          if (
            typeof item !== 'object' ||
            item === null ||
            (item as { type?: unknown }).type !== AssetType.TextureAtlas ||
            !('quad' in item)
          )
            return item;
          const { quad: _invalidQuad, ...withoutQuad } = item as Record<string, unknown>;
          void _invalidQuad;
          if (!isProjectContent(withoutQuad)) return item;
          repairedAtlasIds.push(withoutQuad.id);
          return withoutQuad;
        })
      : config.content;
    if (
      !isAssetName(config.name) ||
      typeof config.version !== 'number' ||
      !Number.isInteger(config.version) ||
      config.version < 0 ||
      config.version > MAX_U16 ||
      !Array.isArray(rawContent) ||
      !rawContent.every(isProjectContent)
    ) {
      throw new Error('Project configuration is invalid.');
    }
    if (repairedAtlasIds.length || migratedLegacyFolders) {
      await writeFile(configPath, `${JSON.stringify({ ...config, content: rawContent }, null, 2)}\n`, 'utf8');
      await Promise.all(
        repairedAtlasIds.map((id) =>
          rm(path.join(path.dirname(configPath), 'assets', String(id).padStart(5, '0'), 'quad.json'), { force: true })
        )
      );
    }
    // Migrate manifests which stored image bytes in config.json. Asset payloads
    // now live in each asset's directory, so loaded content is normalized too.
    const content = (rawContent as ProjectContent[]).map(({ data, ...item }) => {
      void data;
      return item;
    });
    if (
      new Set(content.map((item) => item.id)).size !== content.length ||
      content.some((item) => item.parentId !== 0 && !content.some((parent) => parent.id === item.parentId))
    )
      throw new Error('Project configuration is invalid.');

    return new ProjectConfigProxy(configPath, { content, name: config.name, version: config.version });
  }

  private constructor(
    private readonly configPath: string,
    private readonly config: ProjectConfig
  ) {}

  get content(): ProjectContent[] {
    return this.config.content;
  }

  get name(): string {
    return this.config.name;
  }

  get version(): number {
    return this.config.version;
  }

  async addFolder(name: string, parentId: number): Promise<ProjectContent> {
    if (
      !isAssetName(name) ||
      !this.config.content.some(
        (item) =>
          item.id === parentId && [AssetType.Folder, AssetType.Bundle, AssetType.TextureAtlas].includes(item.type)
      )
    ) {
      throw new Error('Folder is invalid.');
    }
    if (this.config.content.some((item) => item.parentId === parentId && item.name === name)) {
      throw new Error('A sibling with this name already exists.');
    }
    const id = Math.max(0, ...this.config.content.map((item) => item.id)) + 1;
    if (id > MAX_U16) throw new Error('The maximum number of assets has been reached.');

    const folder = createProjectContent(id, name, parentId, AssetType.Folder);
    this.config.content.push(folder);
    await this.save();
    return folder;
  }

  async addBundle(name: string, parentId: number): Promise<ProjectContent> {
    if (
      !isAssetName(name) ||
      !this.config.content.some((item) => item.id === parentId && item.type === AssetType.Folder)
    ) {
      throw new Error('Bundle is invalid.');
    }
    if (this.config.content.some((item) => item.parentId === parentId && item.name === name)) {
      throw new Error('A sibling with this name already exists.');
    }
    const id = Math.max(0, ...this.config.content.map((item) => item.id)) + 1;
    if (id > MAX_U16) throw new Error('The maximum number of assets has been reached.');

    const bundle = createProjectContent(id, name, parentId, AssetType.Bundle);
    this.config.content.push(bundle);
    await this.save();
    return bundle;
  }

  async addBundleFolder(name: string, parentId: number): Promise<ProjectContent> {
    return this.addFolder(name, parentId);
  }

  async addTextureAtlas(name: string, parentId: number): Promise<ProjectContent> {
    return this.addContainerContent(name, parentId, AssetType.TextureAtlas);
  }

  async addBitmapFont(name: string, parentId: number): Promise<ProjectContent> {
    return this.addContainerContent(name, parentId, AssetType.BitmapFont);
  }

  async addAtlasFolder(name: string, parentId: number): Promise<ProjectContent> {
    return this.addFolder(name, parentId);
  }

  async setTextureAtlasQuad(id: number, quad: ProjectTextureAtlasQuad, spritesheetKeys?: Record<string, number>): Promise<ProjectContent> {
    const atlas = this.config.content.find((item) => item.id === id && item.type === AssetType.TextureAtlas);
    const imageIds = this.getDescendantImages(id).map((item) => item.id);
    const itemImageIds = new Set(quad.items.map((item) => item.id));
    if (!atlas || itemImageIds.size !== imageIds.length || !imageIds.every((imageId) => itemImageIds.has(imageId))) {
      throw new Error('Texture atlas layout is invalid.');
    }
    const updated = { ...atlas, quad, spritesheetKeys: spritesheetKeys ?? atlas.spritesheetKeys };
    this.config.content[this.config.content.indexOf(atlas)] = updated;
    await writeFile(
      path.join(path.dirname(this.configPath), 'assets', String(id).padStart(5, '0'), 'quad.json'),
      `${JSON.stringify(quad, null, 2)}\n`,
      'utf8'
    );
    await this.save();
    return updated;
  }

  async markTextureAtlasOutdatedByImage(id: number): Promise<void> {
    const image = this.config.content.find((item) => item.id === id && item.type === AssetType.Image);
    const atlasId = image ? this.getAncestorAtlasId(image.parentId) : undefined;
    const atlas =
      atlasId === undefined
        ? undefined
        : this.config.content.find((item) => item.id === atlasId && item.type === AssetType.TextureAtlas);
    if (!atlas?.quad || atlas.quad.outdated) return;
    const quad = { ...atlas.quad, outdated: true };
    this.config.content[this.config.content.indexOf(atlas)] = { ...atlas, quad };
    await this.save();
    await writeFile(
      path.join(path.dirname(this.configPath), 'assets', String(atlas.id).padStart(5, '0'), 'quad.json'),
      `${JSON.stringify(quad, null, 2)}\n`,
      'utf8'
    );
  }

  getNextContentId(): number {
    const id = Math.max(0, ...this.config.content.map((item) => item.id)) + 1;
    if (id > MAX_U16) throw new Error('The maximum number of assets has been reached.');
    return id;
  }

  async addAsset(
    name: string,
    parentId: number,
    type: AssetType.Image | AssetType.Font,
    id = this.getNextContentId()
  ): Promise<ProjectContent> {
    if (
      !isAssetName(name) ||
      !this.config.content.some((item) => item.id === parentId && item.type === AssetType.Bundle)
    ) {
      throw new Error('Asset is invalid.');
    }
    if (this.config.content.some((item) => item.parentId === parentId && item.name === name)) {
      throw new Error('A sibling with this name already exists.');
    }
    if (!Number.isInteger(id) || id < 0 || id > MAX_U16 || this.config.content.some((item) => item.id === id)) {
      throw new Error('Asset ID is invalid.');
    }

    const asset = createProjectContent(id, name, parentId, type);
    this.config.content.push(asset);
    await this.save();
    return asset;
  }

  async deleteContent(ids: ReadonlySet<number>): Promise<void> {
    if (!ids.size) return;

    this.config.content = this.config.content.filter((item) => !ids.has(item.id));
    await this.save();
  }

  async renameFolder(id: number, name: string): Promise<ProjectContent> {
    if (!isAssetName(name)) throw new Error('Folder name must be 1 to 32 printable ASCII characters.');
    const folder = this.config.content.find((item) => item.id === id && item.type === AssetType.ProjectFolder);
    if (!folder || folder.parentId === 0) throw new Error('Folder not found.');
    if (this.config.content.some((item) => item.id !== id && item.parentId === folder.parentId && item.name === name)) {
      throw new Error('A sibling with this name already exists.');
    }
    const renamed = { ...folder, name };
    this.config.content[this.config.content.indexOf(folder)] = renamed;
    await this.save();
    return renamed;
  }

  async renameBundle(id: number, name: string): Promise<ProjectContent> {
    if (!isAssetName(name)) throw new Error('Bundle name must be 1 to 32 printable ASCII characters.');
    const bundle = this.config.content.find((item) => item.id === id && item.type === AssetType.Bundle);
    if (!bundle) throw new Error('Bundle not found.');
    if (this.config.content.some((item) => item.id !== id && item.parentId === bundle.parentId && item.name === name)) {
      throw new Error('A sibling with this name already exists.');
    }

    const renamed = { ...bundle, name };
    this.config.content[this.config.content.indexOf(bundle)] = renamed;
    await this.save();
    return renamed;
  }

  async renameBundleFolder(id: number, name: string): Promise<ProjectContent> {
    return this.renameFolder(id, name);
  }

  async renameTextureAtlas(id: number, name: string): Promise<ProjectContent> {
    return this.renameBundleContent(id, name, AssetType.TextureAtlas, 'Texture atlas');
  }

  async renameBitmapFont(id: number, name: string): Promise<ProjectContent> {
    return this.renameBundleContent(id, name, AssetType.BitmapFont, 'Bitmap font');
  }

  async renameAtlasFolder(id: number, name: string): Promise<ProjectContent> {
    return this.renameFolder(id, name);
  }

  async moveFolder(id: number, parentId: number): Promise<ProjectContent> {
    const folder = this.config.content.find((item) => item.id === id && item.type === AssetType.Folder);
    if (!folder || folder.parentId === 0) {
      throw new Error('Folder not found.');
    }
    for (let ancestorId = parentId; ancestorId !== 0;) {
      if (ancestorId === id) throw new Error('A folder cannot be moved into itself.');
      ancestorId = this.config.content.find((item) => item.id === ancestorId)?.parentId ?? 0;
    }
    return this.moveContent(id, parentId);
  }

  async moveBundle(id: number, parentId: number): Promise<ProjectContent> {
    const bundle = this.config.content.find((item) => item.id === id && item.type === AssetType.Bundle);
    if (!bundle || !this.config.content.some((item) => item.id === parentId && item.type === AssetType.Folder)) {
      throw new Error('Bundle or target folder not found.');
    }
    const moved = { ...bundle, name: this.getAvailableMovedName(id, parentId, bundle.name), parentId };
    this.config.content[this.config.content.indexOf(bundle)] = moved;
    await this.save();
    return moved;
  }

  async moveContent(id: number, parentId: number): Promise<ProjectContent> {
    const content = this.config.content.find((item) => item.id === id);
    const parent = this.config.content.find((item) => item.id === parentId);
    const allowedParentTypes: Partial<Record<AssetType, readonly AssetType[]>> = {
      [AssetType.Bundle]: [AssetType.Folder],
      [AssetType.Folder]: [AssetType.Bundle, AssetType.Folder, AssetType.TextureAtlas],
      [AssetType.Image]: [AssetType.Bundle, AssetType.Folder, AssetType.TextureAtlas],
      [AssetType.Font]: [AssetType.Bundle, AssetType.Folder, AssetType.BitmapFont],
      [AssetType.TextureAtlas]: [AssetType.Bundle, AssetType.Folder],
      [AssetType.BitmapFont]: [AssetType.Bundle, AssetType.Folder]
    };
    if (!content || !parent || !allowedParentTypes[content.type]?.includes(parent.type)) {
      throw new Error('Content or target is invalid.');
    }
    for (let ancestorId = parentId; ancestorId !== 0;) {
      if (ancestorId === id) throw new Error('Content cannot be moved into itself.');
      ancestorId = this.config.content.find((item) => item.id === ancestorId)?.parentId ?? 0;
    }
    const sourceAtlasId = this.getAncestorAtlasId(content.parentId);
    const targetAtlasId = this.getAncestorAtlasId(parentId);
    const targetBitmapFontId = this.getAncestorBitmapFontId(parentId);
    const targetBundleId = this.getAncestorBundleId(parentId);
    if (targetBitmapFontId && content.type !== AssetType.Font) {
      throw new Error('Only fonts can be moved into a bitmap font.');
    }
    if (targetAtlasId && content.type === AssetType.Font) {
      throw new Error('Fonts cannot be moved into a texture atlas.');
    }
    if (content.type === AssetType.Folder && targetAtlasId && !this.hasOnlyAtlasCompatibleContents(id)) {
      throw new Error('Only folders containing images and folders can be moved into a texture atlas.');
    }
    if (
      content.type === AssetType.Folder &&
      !targetAtlasId &&
      !targetBundleId &&
      !this.hasOnlyProjectCompatibleContents(id)
    ) {
      throw new Error('Only folders and bundles can be moved into the project hierarchy.');
    }
    if (
      (content.type === AssetType.Image ||
        content.type === AssetType.Font ||
        content.type === AssetType.TextureAtlas ||
        content.type === AssetType.BitmapFont) &&
      !targetAtlasId &&
      !targetBundleId
    ) {
      throw new Error('Assets can only be moved into a bundle or texture atlas.');
    }
    if ((content.type === AssetType.BitmapFont || content.type === AssetType.TextureAtlas) && targetAtlasId)
      throw new Error('Asset containers cannot be moved into a texture atlas.');
    const moved = { ...content, name: this.getAvailableMovedName(id, parentId, content.name), parentId };
    this.config.content[this.config.content.indexOf(content)] = moved;
    // Rearranging existing content within one atlas changes only its folder
    // structure, not the image set used to build the atlas.
    if (sourceAtlasId !== targetAtlasId) await this.invalidateAtlases([sourceAtlasId, targetAtlasId]);
    else if (content.type === AssetType.Image && content.name !== moved.name) await this.markTextureAtlasOutdatedByImage(id);
    await this.save();
    return moved;
  }

  async duplicateContent(ids: readonly number[], targetParentId?: number, save = true): Promise<ProjectContent[]> {
    const sourceIds = new Set(ids);
    const sources = this.config.content.filter((item) => sourceIds.has(item.id));
    if (
      !sources.length ||
      sources.length !== sourceIds.size ||
      sources.some(({ type }) => type === AssetType.Project)
    ) {
      throw new Error('Content not found.');
    }

    const roots = sources.filter(({ parentId }) => !sourceIds.has(parentId));
    // Items may have been moved after creation, so manifest order is not
    // necessarily tree order (an image can precede its atlas). Build a
    // parent-first sequence so every copied parent has an ID before its child.
    const sourceContent: ProjectContent[] = [];
    const pending = [...roots];
    for (const source of pending) {
      sourceContent.push(source);
      pending.push(...this.config.content.filter((item) => item.parentId === source.id));
    }
    const sourceById = new Map(sourceContent.map((item) => [item.id, item]));
    const allowedParentTypes: Partial<Record<AssetType, readonly AssetType[]>> = {
      [AssetType.Folder]: [AssetType.Folder, AssetType.Bundle, AssetType.TextureAtlas],
      [AssetType.Bundle]: [AssetType.Folder],
      [AssetType.TextureAtlas]: [AssetType.Bundle, AssetType.Folder],
      [AssetType.Image]: [AssetType.Bundle, AssetType.Folder, AssetType.TextureAtlas],
      [AssetType.Font]: [AssetType.Bundle, AssetType.Folder, AssetType.BitmapFont],
      [AssetType.BitmapFont]: [AssetType.Bundle, AssetType.Folder]
    };
    const existingNamesByParentId = new Map<number, Set<string>>();
    const getNames = (parentId: number) =>
      existingNamesByParentId.get(parentId) ??
      new Set(this.config.content.filter((item) => item.parentId === parentId).map((item) => item.name));
    const idBySourceId = new Map<number, number>();
    let nextId = this.getNextContentId();
    const copied: ProjectContent[] = [];
    const getContainerType = (id: number): AssetType | undefined => {
      for (let currentId = id; currentId !== 0;) {
        const item = copied.find((candidate) => candidate.id === currentId) ??
          this.config.content.find((candidate) => candidate.id === currentId);
        if (!item) return undefined;
        if (item.type === AssetType.TextureAtlas || item.type === AssetType.BitmapFont || item.type === AssetType.Bundle)
          return item.type;
        currentId = item.parentId;
      }
      return undefined;
    };

    for (const source of sourceContent) {
      const parentId = sourceById.has(source.parentId)
        ? idBySourceId.get(source.parentId)!
        : (targetParentId ?? source.parentId);
      const parent =
        this.config.content.find((item) => item.id === parentId) ?? copied.find((item) => item.id === parentId);
      if (!parent || !allowedParentTypes[source.type]?.includes(parent.type))
        throw new Error('Content or target is invalid.');
      const containerType = getContainerType(parentId);
      if ((containerType === AssetType.TextureAtlas && source.type !== AssetType.Image && source.type !== AssetType.Folder) ||
          (containerType === AssetType.BitmapFont && source.type !== AssetType.Font) ||
          (source.type === AssetType.Folder && containerType === AssetType.TextureAtlas &&
            !this.hasOnlyAtlasCompatibleContents(source.id)) ||
          ((source.type === AssetType.Image || source.type === AssetType.Font ||
            source.type === AssetType.TextureAtlas || source.type === AssetType.BitmapFont) &&
            containerType !== AssetType.Bundle && containerType !== AssetType.TextureAtlas &&
            containerType !== AssetType.BitmapFont))
        throw new Error('Content or target is invalid.');

      const names = getNames(parentId);
      existingNamesByParentId.set(parentId, names);
      let name = source.name;
      for (let index = 1; names.has(name); ++index) {
        const suffix = ` (${index})`;
        name = `${source.name.slice(0, 32 - suffix.length)}${suffix}`;
      }
      names.add(name);
      if (nextId > MAX_U16) throw new Error('The maximum number of assets has been reached.');

      const copy = { ...source, id: nextId++, name, parentId };
      idBySourceId.set(source.id, copy.id);
      copied.push(copy);
    }

    this.config.content.push(...copied);
    if (save) await this.save();
    return copied;
  }

  async renameProject(name: string): Promise<string> {
    const projectName = name.trim();
    if (!isAssetName(projectName)) throw new Error('Project name must be 1 to 32 printable ASCII characters.');

    this.config.name = projectName;
    await this.save();

    return projectName;
  }

  private async addContainerContent(
    name: string,
    parentId: number,
    type: AssetType.TextureAtlas | AssetType.BitmapFont
  ): Promise<ProjectContent> {
    if (
      !isAssetName(name) ||
      !this.config.content.some(
        (item) => item.id === parentId && (item.type === AssetType.Bundle || item.type === AssetType.Folder)
      ) ||
      !this.getAncestorBundleId(parentId) ||
      this.getAncestorAtlasId(parentId) ||
      this.getAncestorBitmapFontId(parentId)
    ) {
      throw new Error('Bundle content is invalid.');
    }
    if (this.config.content.some((item) => item.parentId === parentId && item.name === name)) {
      throw new Error('A sibling with this name already exists.');
    }
    const id = Math.max(0, ...this.config.content.map((item) => item.id)) + 1;
    if (id > MAX_U16) throw new Error('The maximum number of assets has been reached.');

    const content = createProjectContent(id, name, parentId, type);
    this.config.content.push(content);
    await this.save();
    return content;
  }

  private getDescendantImages(parentId: number): ProjectContent[] {
    const images: ProjectContent[] = [];
    const pending = [parentId];
    while (pending.length) {
      const currentId = pending.pop()!;
      for (const item of this.config.content.filter((candidate) => candidate.parentId === currentId)) {
        if (item.type === AssetType.Image) images.push(item);
        else pending.push(item.id);
      }
    }
    return images;
  }

  private getAncestorAtlasId(id: number): number | undefined {
    for (let currentId = id; currentId !== 0;) {
      const current = this.config.content.find((item) => item.id === currentId);
      if (!current) return undefined;
      if (current.type === AssetType.TextureAtlas) return current.id;
      currentId = current.parentId;
    }
    return undefined;
  }

  private getAncestorBitmapFontId(id: number): number | undefined {
    for (let currentId = id; currentId !== 0;) {
      const current = this.config.content.find((item) => item.id === currentId);
      if (!current) return undefined;
      if (current.type === AssetType.BitmapFont) return current.id;
      currentId = current.parentId;
    }
    return undefined;
  }

  private getAncestorBundleId(id: number): number | undefined {
    for (let currentId = id; currentId !== 0;) {
      const current = this.config.content.find((item) => item.id === currentId);
      if (!current) return undefined;
      if (current.type === AssetType.Bundle) return current.id;
      currentId = current.parentId;
    }
    return undefined;
  }

  private hasOnlyAtlasCompatibleContents(id: number): boolean {
    const pending = [id];
    while (pending.length) {
      const currentId = pending.pop()!;
      for (const item of this.config.content.filter((candidate) => candidate.parentId === currentId)) {
        if (item.type !== AssetType.Image && item.type !== AssetType.Folder) return false;
        if (item.type === AssetType.Folder) pending.push(item.id);
      }
    }
    return true;
  }

  private hasOnlyProjectCompatibleContents(id: number): boolean {
    const pending = [id];
    while (pending.length) {
      const currentId = pending.pop()!;
      for (const item of this.config.content.filter((candidate) => candidate.parentId === currentId)) {
        if (item.type !== AssetType.Folder && item.type !== AssetType.Bundle) return false;
        if (item.type === AssetType.Folder) pending.push(item.id);
      }
    }
    return true;
  }

  private async invalidateAtlases(ids: readonly (number | undefined)[]): Promise<void> {
    for (const id of new Set(ids)) {
      if (!id) continue;
      const atlas = this.config.content.find((item) => item.id === id && item.type === AssetType.TextureAtlas);
      if (!atlas?.quad) continue;
      this.config.content[this.config.content.indexOf(atlas)] = (() => {
        const { quad: _quad, ...withoutQuad } = atlas;
        void _quad;
        return withoutQuad;
      })();
      await rm(path.join(path.dirname(this.configPath), 'assets', String(id).padStart(5, '0'), 'quad.json'), {
        force: true
      });
    }
  }

  private getAvailableMovedName(id: number, parentId: number, name: string): string {
    const siblingNames = new Set(
      this.config.content.filter((item) => item.id !== id && item.parentId === parentId).map((item) => item.name)
    );
    if (!siblingNames.has(name)) return name;

    for (let suffixIndex = 1; ; suffixIndex++) {
      const suffix = ` (${suffixIndex})`;
      const candidate = `${name.slice(0, 32 - suffix.length)}${suffix}`;
      if (!siblingNames.has(candidate)) return candidate;
    }
  }

  private async renameBundleContent(
    id: number,
    name: string,
    type: AssetType.BundleFolder | AssetType.TextureAtlas | AssetType.AtlasFolder | AssetType.BitmapFont,
    label: string
  ): Promise<ProjectContent> {
    if (!isAssetName(name)) throw new Error(`${label} name must be 1 to 32 printable ASCII characters.`);
    const content = this.config.content.find((item) => item.id === id && item.type === type);
    if (!content) throw new Error(`${label} not found.`);
    if (
      this.config.content.some((item) => item.id !== id && item.parentId === content.parentId && item.name === name)
    ) {
      throw new Error('A sibling with this name already exists.');
    }

    const renamed = { ...content, name };
    this.config.content[this.config.content.indexOf(content)] = renamed;
    await this.save();
    return renamed;
  }

  async save(): Promise<void> {
    await writeFile(this.configPath, `${JSON.stringify(this.config, null, 2)}\n`, 'utf8');
  }
}
