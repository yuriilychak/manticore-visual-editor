import type { ProjectImageMetadata } from '@manticore/project';
import type { BitmapFontGeneratedFile, BitmapFontImageAsset } from '@manticore/project';
import type { BitmapFontGenerationStatus } from '@manticore/project';
import type { ProjectFontDetails } from '@manticore/project';
import type { ProjectImageInfo } from '@manticore/project';
import type { ImagePreparation, PreparedImage, ProjectImagePolygonSettingsInput } from '@manticore/project/image-polygon-settings';
import type { ProjectContent } from '@manticore/project/types';
import type { ProjectTextureAtlasQuad } from '@manticore/project/types';
import type { ProjectSpritesheets } from '@manticore/project/types';
import type { AtlasOutputJob, AtlasOutputProgress } from 'atlas-output-pipeline';
import type { AtlasImage, AtlasLayout, PolygonPackingOptions } from 'atlas-packer';

import type {
  NewProjectOptions,
  ProjectCreationValidation,
  ProjectInfo,
  RestoredProject,
  WindowControls
} from './types';

type PackPolygons = NonNullable<PolygonPackingOptions['packPolygons']>;

export {};

declare global {
  interface Window {
    manticore?: {
      cancelAtlas?: (jobId: string) => Promise<void>;
      renderSprites?: (projectPath: string, id: number, quad: ProjectTextureAtlasQuad, inputVersions: Record<number, string>, progress: (event: AtlasOutputProgress) => void, jobId?: string) => Promise<boolean>;
      packPolygons?: (...args: [...Parameters<PackPolygons>, jobId?: string]) => ReturnType<PackPolygons>;
      packQuad?: (images: readonly AtlasImage[], jobId?: string) => Promise<AtlasLayout | null>;
      createWindow: (language: string) => Promise<void>;
      createProjectFolder: (projectPath: string, parentId: number, name: string) => Promise<ProjectContent>;
      createProjectBundle: (projectPath: string, parentId: number, name: string) => Promise<ProjectContent>;
      createProjectBundleFolder?: (projectPath: string, parentId: number, name: string) => Promise<ProjectContent>;
      createProjectAtlasFolder?: (projectPath: string, parentId: number, name: string) => Promise<ProjectContent>;
      openProject: () => Promise<ProjectInfo>;
      loadImportImages?: (
        filePaths: string[]
      ) => Promise<Array<{ content: ArrayBuffer; name: string; path: string; type: string; polygonSettings?: Uint8Array }>>;
      loadImportFontPreviews?: (filePaths: string[]) => Promise<Array<{ content: ArrayBuffer; path: string }>>;
      prepareImage?: (projectPath:string,id:number,options:ImagePreparation)=>Promise<PreparedImage|null>;
      loadImageSource?: (projectPath: string, id: number) => Promise<ArrayBuffer>;
      loadFontDetails?: (projectPath: string, id: number) => Promise<ProjectFontDetails>;
      loadFontSource?: (projectPath: string, id: number) => Promise<ArrayBuffer>;
      loadBitmapFontData?: (projectPath: string, id: number) => Promise<ArrayBuffer | null>;
      loadBitmapFontStatus?: (projectPath: string, id: number) => Promise<BitmapFontGenerationStatus>;
      saveBitmapFontData?: (projectPath: string, id: number, data: Uint8Array, images?: BitmapFontImageAsset[]) => Promise<void>;
      saveBitmapFontGeneration?: (projectPath: string, id: number, version: number, files: BitmapFontGeneratedFile[], jobs: AtlasOutputJob[], progress: (event: AtlasOutputProgress) => void) => Promise<BitmapFontGenerationStatus>;
      hasAssetFolder?: (projectPath: string, id: number) => Promise<boolean>;
      openAssetFolder?: (projectPath: string, id: number) => Promise<void>;
      loadImageMetadata?: (projectPath: string, id: number) => Promise<ProjectImageMetadata>;
      loadSpritesheets?: (projectPath: string) => Promise<ProjectSpritesheets>;
      loadTextureAtlas?: (
        projectPath: string,
        id: number
      ) => Promise<{ image: ArrayBuffer; inputImage?: ArrayBuffer; quad: ProjectTextureAtlasQuad }>;
      applyImagePolygonSettings?: (
        projectPath: string,
        id: number,
        settings: ProjectImagePolygonSettingsInput
      ) => Promise<ProjectImageMetadata>;
      saveImageInfo?: (projectPath: string, id: number, imageInfo: ProjectImageInfo) => Promise<ProjectImageMetadata>;
      saveTextureAtlas?: (
        projectPath: string,
        id: number,
        job: AtlasOutputJob,
        quad: ProjectTextureAtlasQuad,
        progress: (event: AtlasOutputProgress) => void,
        inputVersions?: Record<number, string>,
        jobId?: string
      ) => Promise<ProjectContent>;
      saveSpritesheets?: (projectPath: string, spritesheets: ProjectSpritesheets) => Promise<void>;
      selectImportFiles?: () => Promise<string[]>;
      importAssets?: (
        projectPath: string,
        bundleId: number,
        assets: Array<{ filePath: string; polygonSettings?: Uint8Array }>,
        jobId: string
      ) => Promise<Array<{ asset: ProjectContent | null; error: string | null; filePath: string }>>;
      onImportAssetsProgress?: (
        listener: (
          jobId: string,
          result: { asset: ProjectContent | null; error: string | null; filePath: string }
        ) => void
      ) => () => void;
      moveProjectFolder?: (projectPath: string, id: number, parentId: number) => Promise<ProjectContent>;
      moveProjectBundle?: (projectPath: string, id: number, parentId: number) => Promise<ProjectContent>;
      moveProjectContent?: (projectPath: string, id: number, parentId: number) => Promise<ProjectContent>;
      renameProject?: (projectPath: string, name: string) => Promise<string>;
      renameProjectBundle?: (projectPath: string, id: number, name: string) => Promise<ProjectContent>;
      renameProjectBundleFolder?: (projectPath: string, id: number, name: string) => Promise<ProjectContent>;
      renameProjectAtlasFolder?: (projectPath: string, id: number, name: string) => Promise<ProjectContent>;
      renameProjectFolder?: (projectPath: string, id: number, name: string) => Promise<ProjectContent>;
      renameProjectTextureAtlas?: (projectPath: string, id: number, name: string) => Promise<ProjectContent>;
      renameProjectBitmapFont?: (projectPath: string, id: number, name: string) => Promise<ProjectContent>;
      restoreLastOpenedProject: () => Promise<RestoredProject>;
      createProjectTextureAtlas?: (projectPath: string, parentId: number, name: string) => Promise<ProjectContent>;
      createProjectBitmapFont?: (projectPath: string, parentId: number, name: string) => Promise<ProjectContent>;
      deleteProjectContent?: (projectPath: string, ids: number[]) => Promise<number[]>;
      duplicateProjectContent?: (
        projectPath: string,
        ids: number[],
        targetParentId?: number
      ) => Promise<ProjectContent[]>;
      createProject: (options: NewProjectOptions) => Promise<ProjectInfo>;
      canCreateProject: (options: NewProjectOptions) => Promise<ProjectCreationValidation>;
      platform: string;
      selectProjectLocation: () => Promise<string>;
      windowControls: WindowControls;
    };
  }
}
