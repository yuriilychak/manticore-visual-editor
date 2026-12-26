import type { RuntimeFile } from '@snowb/font-engine';
import type { AtlasOutputJob } from 'atlas-output-pipeline';
import { engine } from 'src/engine';
import { getExportProjectData } from 'src/store/legend';
import { projectStore$ } from 'src/store/legend/project-store';
import { styleStore$ } from 'src/store/legend/stores/style-store';

import { generationInput } from './shared-font-family';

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
  const { files, pages } = await session.exportRuntime(generationInput(project, sizes, groups), { onProgress });
  return { files, jobs: pages.map((page) => ({ ...page, assetId, subfolder: 'generated' })) };
}
