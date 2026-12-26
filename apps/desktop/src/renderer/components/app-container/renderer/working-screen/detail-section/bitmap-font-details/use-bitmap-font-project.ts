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

export function useBitmapFontProject(item: ProjectContent, strictFonts: boolean, dispatch: Dispatch<ProjectAction>) {
  const { childrenIdsByParentId, contentById, projectPath } = useProjectStructure();
  useEffect(() => {
    let cancelled = false;
    dispatch({ type: 'loading' });
    const loadEditor = async () => {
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
        (data === null ||
          (!loadFontSource && fontIds.length > 0) ||
          results.some((result) => result.status === 'rejected'))
      )
        throw new Error('Could not load the saved bitmap font and all its font sources.');
      const fonts = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
      if (!cancelled) dispatch({ type: 'loaded', project: { name: item.name, fonts, data } });
    };
    void loadEditor().catch((error: unknown) => {
      if (cancelled) return;
      dispatch({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    });
    return () => {
      cancelled = true;
    };
  }, [childrenIdsByParentId, contentById, dispatch, strictFonts, item.id, item.name, projectPath]);

  return projectPath;
}
