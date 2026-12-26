import type { ProjectContent } from '@manticore/project/types';
import { memo } from 'react';

import ClearRounded from '@mui/icons-material/ClearRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import { Box, IconButton, InputAdornment, Paper, TextField } from '@mui/material';

import { withLocalizedProps } from '../../../../../../../localization';

import { ATLAS_IMAGES_SX } from './constants';
import SpriteImage from './sprite-image';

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
}: AtlasImagesSectionProps) => (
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
        <Box aria-label={atlasImagesLabel} sx={ATLAS_IMAGES_SX.imageList}>
          {images.map((image) => (
            <SpriteImage
              checked={checkedIds.has(image.id)}
              image={image}
              key={image.id}
              onCheckedChange={onCheckedChange}
              projectPath={projectPath}
            />
          ))}
        </Box>
      </Paper>
    </Box>
);

const LocalizedAtlasImagesSection = withLocalizedProps(ATLAS_IMAGES_LOCALE_KEYS)(AtlasImagesSection);

export default memo(LocalizedAtlasImagesSection);
