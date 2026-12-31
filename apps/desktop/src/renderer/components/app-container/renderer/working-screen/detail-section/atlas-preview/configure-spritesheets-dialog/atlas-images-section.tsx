import type { ProjectContent } from '@manticore/project/types';
import { memo } from 'react';

import ClearRounded from '@mui/icons-material/ClearRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import { Box, IconButton, InputAdornment, Paper, TextField } from '@mui/material';

import { withLocalizedProps } from '../../../../../../../localization';

import { ATLAS_IMAGES_SX } from './constants';
import SpriteImage from './sprite-image';
import { useSpriteRows } from './use-sprite-rows';

const ATLAS_IMAGES_LOCALE_KEYS = {
  atlasImagesLabel: 'details.atlasImages',
  clearSearchLabel: 'details.clearSearch',
  searchImagesLabel: 'details.searchImages'
};

type AtlasImagesSectionProps = {
  atlasImagesLabel: string;
  checkedIds: ReadonlySet<number>;
  clearSearchLabel: string;
  images: readonly ProjectContent[];
  onCheckedChange: (id: number, checked: boolean) => void;
  onSearchChange: (value: string) => void;
  projectPath: string;
  searchImagesLabel: string;
  search: string;
};

const AtlasImagesSection = ({
  atlasImagesLabel,
  checkedIds,
  clearSearchLabel,
  images,
  onCheckedChange,
  onSearchChange,
  projectPath,
  searchImagesLabel,
  search
}: AtlasImagesSectionProps) => {
  const { listRef, rows, totalSize } = useSpriteRows(images.length);
  return (
    <Box sx={ATLAS_IMAGES_SX.root}>
      <Paper component="section" elevation={0} sx={ATLAS_IMAGES_SX.paper}>
        <TextField
          aria-label={searchImagesLabel}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={searchImagesLabel}
          size="small"
          slotProps={{
            input: {
              endAdornment: search && (
                <InputAdornment position="end">
                  <IconButton
                    aria-label={clearSearchLabel}
                    onClick={() => onSearchChange('')}
                    size="small"
                    sx={ATLAS_IMAGES_SX.clearSearchButton}
                  >
                    <ClearRounded sx={ATLAS_IMAGES_SX.searchIcon} />
                  </IconButton>
                </InputAdornment>
              ),
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRounded sx={ATLAS_IMAGES_SX.searchIcon} />
                </InputAdornment>
              )
            }
          }}
          sx={ATLAS_IMAGES_SX.input}
          value={search}
        />
        <Box aria-label={atlasImagesLabel} ref={listRef} sx={ATLAS_IMAGES_SX.imageList}>
          <Box flexShrink={0} height={totalSize} position="relative">
            {rows.map(({ index, start }) => {
              const image = images[index];
              return (
                <Box key={image.id} position="absolute" top={start} width="100%">
                  <SpriteImage
                    checked={checkedIds.has(image.id)}
                    image={image}
                    onCheckedChange={onCheckedChange}
                    projectPath={projectPath}
                  />
                </Box>
              );
            })}
          </Box>
        </Box>
      </Paper>
    </Box>
  );
};

const LocalizedAtlasImagesSection = withLocalizedProps(ATLAS_IMAGES_LOCALE_KEYS)(AtlasImagesSection);

export default memo(LocalizedAtlasImagesSection);
