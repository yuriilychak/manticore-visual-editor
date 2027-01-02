import { engine } from '@bitmap-font/engine';
import { getExportProjectData } from '@bitmap-font/store';
import { projectStore$ } from '@bitmap-font/store/project-store';
import { styleStore$ } from '@bitmap-font/store/style-store';
import type { AtlasOutputJob } from '@manticore/project/types';
import type { RuntimeFile } from '@snowb/font-engine';

import { GenerationInput } from './generation-input';

export type { RuntimeFile as GeneratedRuntimeFile } from '@snowb/font-engine';
/** Build from the packed editor state. The caller saves all files as one generation. */
export async function generateRuntimeFont(
  assetId: number,
  onProgress: (stage: string, done: number, total: number) => void
): Promise<{ files: RuntimeFile[]; jobs: AtlasOutputJob[] }> {
  const project = getExportProjectData();
  const session = engine();
  const { size, sizeRange } = styleStore$.outputFont.get();
  const groups = projectStore$.glyphGroups.get();
  const sizes = await session.mipSizes(size, sizeRange[0], sizeRange[1]);
  const { files, pages } = await session.exportRuntime(new GenerationInput(project, sizes, groups), { onProgress });
  return { files, jobs: pages.map((page) => ({ ...page, assetId, subfolder: 'generated' })) };
}
