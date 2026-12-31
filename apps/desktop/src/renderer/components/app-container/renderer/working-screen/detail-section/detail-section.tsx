import type { ProjectContent } from '@manticore/project/types';
import { type FC, memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Box, Link, Typography } from '@mui/material';

import { AssetType } from '../../../../../../types';
import { PROJECT_ITEM_CONFIG } from '../../../constants';
import { useProjectContent, useProjectSelection } from '../../../project-structure-context';

import { AtlasPreview } from './atlas-preview';
import { BitmapFontDetails } from './bitmap-font-details';
import { FolderBundleDetails } from './folder-bundle-details';
import FontDetails from './font-details/font-details';
import { getSelectedAtlasIds, getSelectedImageIds } from './helpers';
import { ImageDetails } from './image-details';
import MultipleImageDetails from './image-details/multiple-image-details';

const DETAILS_COMPONENT_BY_TYPE: Partial<Record<AssetType, FC<{ item: ProjectContent }>>> = {
  [AssetType.ProjectFolder]: FolderBundleDetails,
  [AssetType.Bundle]: FolderBundleDetails,
  [AssetType.BundleFolder]: FolderBundleDetails,
  [AssetType.Image]: ImageDetails,
  [AssetType.Font]: FontDetails,
  [AssetType.BitmapFont]: BitmapFontDetails
};

const DetailSection: FC = () => {
  const { t } = useTranslation();
  const { childrenIdsByParentId, contentById, projectPath } = useProjectContent();
  const selection = useProjectSelection();
  const selectedItem = selection.length === 1 ? contentById[selection[0]] : undefined;
  const [availableFolderKey, setAvailableFolderKey] = useState('');
  const folderKey = selectedItem ? `${projectPath}:${selectedItem.id}` : '';
  const canHaveAssetFolder = selectedItem && [AssetType.Image, AssetType.Font, AssetType.TextureAtlas, AssetType.BitmapFont].includes(selectedItem.type);
  const hasAssetFolder = Boolean(canHaveAssetFolder && availableFolderKey === folderKey && window.manticore?.openAssetFolder);

  useEffect(() => {
    if (!canHaveAssetFolder || !selectedItem || !window.manticore?.hasAssetFolder) return;
    let active = true;
    void window.manticore.hasAssetFolder(projectPath, selectedItem.id)
      .then((available) => { if (active && available) setAvailableFolderKey(folderKey); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [canHaveAssetFolder, folderKey, projectPath, selectedItem]);
  const selectedImageIds = useMemo(
    () => getSelectedImageIds(childrenIdsByParentId, contentById, selection),
    [childrenIdsByParentId, contentById, selection]
  );
  const selectedAtlasIds = useMemo(() => getSelectedAtlasIds(contentById, selection), [contentById, selection]);
  const HeaderIcon = selectedItem ? PROJECT_ITEM_CONFIG[selectedItem.type].icon : null;
  const DetailsComponent = selectedItem ? DETAILS_COMPONENT_BY_TYPE[selectedItem.type] : undefined;
  const title = selectedItem?.name ?? t('details.title');

  return (
    <Box boxSizing="border-box" height="100%" minHeight={0} overflow="auto" p={1}>
      <Box alignItems="center" display="flex" gap={1} minWidth={0}>
        {HeaderIcon && <HeaderIcon fontSize="small" />}
        <Typography component="h2" minWidth={0} noWrap title={title} variant="subtitle1">
          {title}
        </Typography>
        {selectedItem && (hasAssetFolder
          ? <Link
              aria-label={t('details.openAssetFolder', { id: selectedItem.id })}
              color="text.secondary"
              component="button"
              onClick={() => void window.manticore?.openAssetFolder?.(projectPath, selectedItem.id).catch(() => undefined)}
              type="button"
              variant="caption"
            >#{selectedItem.id}</Link>
          : <Typography color="text.secondary" variant="caption">#{selectedItem.id}</Typography>)}
      </Box>
      {DetailsComponent && selectedItem && (
        <DetailsComponent key={selectedItem.type === AssetType.BitmapFont ? folderKey : undefined} item={selectedItem} />
      )}
      {Boolean(selectedAtlasIds.length) && <AtlasPreview atlasIds={selectedAtlasIds} key={projectPath} />}
      {selectedImageIds.length > 1 && <MultipleImageDetails imageIds={selectedImageIds} key={selectedImageIds.join('-')} />}
    </Box>
  );
};

export default memo(DetailSection);
