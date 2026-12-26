import type { BitmapFontGenerationStatus } from '@manticore/project';
import { AssetType, type ProjectContent } from '@manticore/project/types';
import { type Dispatch, useEffect } from 'react';

import { useProjectStructure } from '../../../../project-structure-context';

import type { EmbeddedBitmapFontProject } from './editor/app/app';

export type BitmapFontDialogProps = {
  item: ProjectContent;
  onClose: () => void;
  onStatusChange: (status: BitmapFontGenerationStatus) => void;
};

export type ProjectAction =
  { type: 'loading' } | { type: 'loaded'; project: EmbeddedBitmapFontProject } | { type: 'error'; message: string };

export async function loadBitmapFontProject(
  item: ProjectContent,
  {
    projectPath,
    childrenIdsByParentId,
    contentById
  }: Pick<ReturnType<typeof useProjectStructure>, 'projectPath' | 'childrenIdsByParentId' | 'contentById'>,
  strictFonts: boolean
) {
  const loadFontSource = window.manticore?.loadFontSource;
  const fontIds = (childrenIdsByParentId[item.id] ?? []).filter((id) => contentById[id]?.type === AssetType.Font);
  const [results, data] = await Promise.all([
    loadFontSource
      ? Promise.allSettled(
          fontIds.map(async (id) => ({
            id,
            name: contentById[id].name,
            buffer: await loadFontSource(projectPath, id)
          }))
        )
      : Promise.resolve([]),
    window.manticore?.loadBitmapFontData?.(projectPath, item.id) ?? Promise.resolve(null)
  ]);
  if (
    strictFonts &&
    (data === null || (!loadFontSource && fontIds.length > 0) || results.some((result) => result.status === 'rejected'))
  )
    throw new Error('Could not load the saved bitmap font and all its font sources.');
  const fonts = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  return { name: item.name, fonts, data };
}

export function useBitmapFontProject(item: ProjectContent, dispatch: Dispatch<ProjectAction>) {
  const structure = useProjectStructure();
  const { childrenIdsByParentId, contentById, projectPath } = structure;
  useEffect(() => {
    let cancelled = false;
    dispatch({ type: 'loading' });
    void loadBitmapFontProject(item, { childrenIdsByParentId, contentById, projectPath }, false)
      .then((project) => {
        if (!cancelled) dispatch({ type: 'loaded', project });
      })
      .catch((error: unknown) => {
        if (!cancelled) dispatch({ type: 'error', message: error instanceof Error ? error.message : String(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [childrenIdsByParentId, contentById, dispatch, item, projectPath]);
  return projectPath;
}
