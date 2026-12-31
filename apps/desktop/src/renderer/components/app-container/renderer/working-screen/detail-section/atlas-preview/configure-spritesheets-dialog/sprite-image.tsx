import type { ProjectContent } from '@manticore/project/types';
import { type DragEventHandler, memo, type MouseEventHandler, useEffect, useState } from 'react';

import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import PreviewRounded from '@mui/icons-material/PreviewRounded';
import { Box, Checkbox, IconButton, Paper, Tooltip, Typography } from '@mui/material';

import { withLocalizedProps } from '../../../../../../../localization';

import { loadPreviewUrl } from './helpers';

const SPRITE_IMAGE_LOCALE_KEYS = { deleteLabel: 'common.delete' };

type SpriteImageProps = {
  checked?: boolean;
  draggable?: boolean;
  deleteLabel: string;
  image: ProjectContent;
  onCheckedChange?: (id: number, checked: boolean) => void;
  onDragStart?: (id: number, event: Parameters<DragEventHandler<HTMLDivElement>>[0]) => void;
  onDrop?: (id: number) => void;
  onRemove?: (id: number) => void;
  onSelect?: (id: number, event: Parameters<MouseEventHandler<HTMLDivElement>>[0]) => void;
  projectPath: string;
  selected?: boolean;
};

const SpriteImage = ({
  checked,
  deleteLabel,
  draggable,
  image,
  onCheckedChange,
  onDragStart,
  onDrop,
  onRemove,
  onSelect,
  projectPath,
  selected
}: SpriteImageProps) => {
  const [loaded, setLoaded] = useState<{ image: ProjectContent; projectPath: string; url: string }>();
  const [isPreviewHovered, setPreviewHovered] = useState(false);
  const loadPreview = () => setPreviewHovered(true);
  const url = loaded?.image === image && loaded.projectPath === projectPath ? loaded.url : '';
  useEffect(() => {
    if (!isPreviewHovered || url) return;
    let active = true;
    void loadPreviewUrl(projectPath, image.id)
      .then((next) => {
        if (active) setLoaded({ image, projectPath, url: next });
        else URL.revokeObjectURL(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [image, isPreviewHovered, projectPath, url]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url]
  );

  const preview = url ? (
    <Box alignItems="center" display="flex" height={96} justifyContent="center" width={96}>
      <Box
        alt={image.name}
        component="img"
        src={url}
        sx={{
          display: 'block',
          imageRendering: 'pixelated',
          maxHeight: '100%',
          maxWidth: '100%',
          objectFit: 'contain'
        }}
      />
    </Box>
  ) : (
    ''
  );

  return (
    <Paper
      aria-selected={onSelect ? selected : undefined}
      component="div"
      draggable={draggable}
      elevation={0}
      onClick={onSelect ? (event) => onSelect(image.id, event) : undefined}
      onDragOver={draggable ? (event) => event.preventDefault() : undefined}
      onDragStart={onDragStart ? (event) => onDragStart(image.id, event) : undefined}
      onDrop={onDrop ? () => onDrop(image.id) : undefined}
      role={onSelect ? 'option' : undefined}
      sx={{
        alignItems: 'center',
        bgcolor: selected ? 'action.selected' : undefined,
        border: 1,
        borderColor: checked || selected ? 'primary.main' : 'divider',
        cursor: onCheckedChange || onSelect ? 'pointer' : 'default',
        display: 'flex',
        gap: 0.25,
        height: 28,
        minWidth: 0,
        px: 0.25
      }}
      tabIndex={onSelect ? 0 : undefined}
    >
      {onCheckedChange && (
        <Checkbox
          checked={Boolean(checked)}
          inputProps={{ 'aria-label': image.name }}
          onChange={(event) => onCheckedChange(image.id, event.target.checked)}
          size="small"
          sx={{ p: 0.25 }}
        />
      )}
      <Tooltip
        open={isPreviewHovered && Boolean(url)}
        slotProps={{ tooltip: { sx: { bgcolor: 'background.paper', maxWidth: 'none', p: 1 } } }}
        title={preview}
      >
        <Box
          aria-label={`${image.name} preview`}
          component="span"
          display="flex"
          onBlur={() => setPreviewHovered(false)}
          onFocus={loadPreview}
          onMouseEnter={loadPreview}
          onMouseLeave={() => setPreviewHovered(false)}
        >
          <PreviewRounded fontSize="inherit" sx={{ fontSize: 14 }} />
        </Box>
      </Tooltip>
      <Typography
        noWrap
        sx={{ flex: 1, fontSize: 10, minWidth: 0, userSelect: 'none' }}
        title={image.name}
        variant="caption"
      >
        {image.name}
      </Typography>
      {onRemove && (
        <IconButton
          aria-label={deleteLabel}
          onClick={(event) => {
            event.stopPropagation();
            onRemove(image.id);
          }}
          size="small"
          sx={{ p: 0.25 }}
        >
          <DeleteOutlineRounded sx={{ fontSize: 14 }} />
        </IconButton>
      )}
    </Paper>
  );
};

const LocalizedSpriteImage = withLocalizedProps(SPRITE_IMAGE_LOCALE_KEYS)(SpriteImage);

export default memo(LocalizedSpriteImage);
