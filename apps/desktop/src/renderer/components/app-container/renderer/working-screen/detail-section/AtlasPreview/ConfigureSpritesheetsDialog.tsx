import type { ProjectContent, ProjectSpritesheets } from '@manticore/project/types';
import {
  type DragEventHandler,
  memo,
  type MouseEventHandler,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { useTranslation } from 'react-i18next';

import AddRounded from '@mui/icons-material/AddRounded';
import ArrowDownwardRounded from '@mui/icons-material/ArrowDownwardRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import ArrowUpwardRounded from '@mui/icons-material/ArrowUpwardRounded';
import ClearRounded from '@mui/icons-material/ClearRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import DriveFileRenameOutlineRounded from '@mui/icons-material/DriveFileRenameOutlineRounded';
import PreviewRounded from '@mui/icons-material/PreviewRounded';
import PauseRounded from '@mui/icons-material/PauseRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  Paper,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';

import { AssetType } from '../../../../../../../types';
import AnimationIcon from '../../../../../custom-icons/AnimationIcon';
import CharacterIcon from '../../../../../custom-icons/CharacterIcon';
import SkinIcon from '../../../../../custom-icons/SkinIcon';
import { useProjectStructure } from '../../../../ProjectStructureContext';

type SpriteImageProps = {
  checked?: boolean;
  draggable?: boolean;
  image: ProjectContent;
  onCheckedChange?: (id: number, checked: boolean) => void;
  onDragStart?: (id: number, event: Parameters<DragEventHandler<HTMLDivElement>>[0]) => void;
  onDrop?: (id: number) => void;
  onRemove?: (id: number) => void;
  onSelect?: (id: number, event: Parameters<MouseEventHandler<HTMLDivElement>>[0]) => void;
  projectPath: string;
  selected?: boolean;
};

const previewUrlCache = new Map<string, Promise<string>>();

const loadPreviewUrl = (projectPath: string, id: number) => {
  const key = `${projectPath}:${id}`;
  const cachedUrl = previewUrlCache.get(key);
  if (cachedUrl) return cachedUrl;
  if (!window.manticore?.loadImageSource) return Promise.reject(new Error('Image preview is unavailable.'));

  const previewUrl = window.manticore
    .loadImageSource(projectPath, id)
    .then((source) => URL.createObjectURL(new Blob([source])))
    .catch((error: unknown) => {
      previewUrlCache.delete(key);
      throw error;
    });
  previewUrlCache.set(key, previewUrl);
  return previewUrl;
};

const SpriteImage = memo(function SpriteImage({
  checked,
  draggable,
  image,
  onCheckedChange,
  onDragStart,
  onDrop,
  onRemove,
  onSelect,
  projectPath,
  selected
}: SpriteImageProps) {
  const { t } = useTranslation();
  const [url, setUrl] = useState('');
  const [isPreviewHovered, setPreviewHovered] = useState(false);
  const loadPreview = () => {
    setPreviewHovered(true);
    if (url) return;
    void loadPreviewUrl(projectPath, image.id)
      .then(setUrl)
      .catch(() => undefined);
  };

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
          aria-label={t('common.delete')}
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
});

const getAtlasImages = (
  atlasIds: readonly number[],
  childrenIdsByParentId: Readonly<Record<number, readonly number[]>>,
  contentById: Readonly<Record<number, ProjectContent>>
) => {
  const imageIds: number[] = [];
  const pending = [...atlasIds];

  while (pending.length) {
    for (const childId of childrenIdsByParentId[pending.pop()!] ?? []) {
      const child = contentById[childId];
      if (child?.type === AssetType.Image) imageIds.push(childId);
      else if (child) pending.push(childId);
    }
  }

  return imageIds
    .map((id) => contentById[id])
    .filter((content): content is ProjectContent => content?.type === AssetType.Image);
};

type ConfigureSpritesheetsDialogProps = {
  atlasIds: readonly number[];
  onClose: () => void;
  open: boolean;
};

type SpriteCategory = 'animation' | 'character' | 'skin';

type U16 = number;
type I16 = number;
type FrameData = { id: U16; offsetX: I16; offsetY: I16; spriteId: U16 };
type AnimationData = { fps: U16; frames: FrameData[]; id: U16; offsetX: I16; offsetY: I16 };
type SkinData = { animations: Record<string, AnimationData>; id: U16 };
type CharacterData = { height: U16; id: U16; skins: Record<string, SkinData>; width: U16 };
type Characters = Record<string, CharacterData>;

const DEFAULT_SKIN = 'Default';
const DEFAULT_ANIMATION = 'Default';

const getInitialSpriteCategories = (characters: Characters): Record<SpriteCategory, string | null> => {
  const character = Object.keys(characters)[0];
  if (!character) return { animation: null, character: null, skin: null };
  const skin = Object.keys(characters[character]!.skins)[0];
  const animation = skin ? Object.keys(characters[character]!.skins[skin]!.animations)[0] : undefined;
  return { animation: animation ?? null, character, skin: skin ?? null };
};

const nextId = (characters: Characters) =>
  Object.values(characters).reduce((maximum, character) => {
    let nextMaximum = Math.max(maximum, character.id);
    for (const skin of Object.values(character.skins)) {
      nextMaximum = Math.max(nextMaximum, skin.id);
      for (const animation of Object.values(skin.animations)) {
        nextMaximum = Math.max(nextMaximum, animation.id, ...animation.frames.map((frame) => frame.id));
      }
    }
    return nextMaximum;
  }, 0) + 1;

const createCharacter = (id: number): CharacterData => ({
  height: 0,
  id,
  skins: {
    [DEFAULT_SKIN]: {
      animations: { [DEFAULT_ANIMATION]: { fps: 30, frames: [], id: id + 2, offsetX: 0, offsetY: 0 } },
      id: id + 1
    }
  },
  width: 0
});

const SPRITE_CATEGORY_ICON = {
  animation: AnimationIcon,
  character: CharacterIcon,
  skin: SkinIcon
};

const SPRITE_SECTION_HEIGHT = 384;

const NUMBER_INPUT_SX = {
  '& input[type=number]': { MozAppearance: 'textfield' },
  '& input[type=number]::-webkit-inner-spin-button, & input[type=number]::-webkit-outer-spin-button': {
    WebkitAppearance: 'none',
    margin: 0
  }
} as const;

type SpriteCategorySelectProps = {
  category: SpriteCategory;
  disabled?: boolean;
  editing: boolean;
  inputValue: string;
  onCancelEdit: (category: SpriteCategory) => void;
  onEdit: (category: SpriteCategory) => void;
  onInputChange: (category: SpriteCategory, value: string) => void;
  onSaveEdit: (category: SpriteCategory, value: string) => void;
  onValueChange: (category: SpriteCategory, value: string | null) => void;
  options: readonly string[];
  value: string | null;
};

const SpriteCategorySelect = memo(function SpriteCategorySelect({
  category,
  disabled,
  editing,
  inputValue,
  onCancelEdit,
  onEdit,
  onInputChange,
  onSaveEdit,
  onValueChange,
  options,
  value
}: SpriteCategorySelectProps) {
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);
  const name = inputValue.trim();
  const canSubmit = Boolean(name) && !options.includes(name);
  const canSaveEdit = Boolean(value) && Boolean(name) && name !== value && !options.includes(name);
  const CategoryIcon = SPRITE_CATEGORY_ICON[category];

  return (
    <Autocomplete
      freeSolo
      disabled={disabled}
      inputValue={inputValue}
      onChange={editing ? undefined : (_event, nextValue) => onValueChange(category, nextValue)}
      onFocus={() => setFocused(true)}
      onInputChange={(_event, nextValue) => onInputChange(category, nextValue)}
      onBlur={() => setFocused(false)}
      options={options}
      size="small"
      sx={{
        '& .MuiAutocomplete-clearIndicator': { display: editing ? 'none' : undefined, p: 0.25 },
        '& .MuiAutocomplete-clearIndicator .MuiSvgIcon-root, & .MuiAutocomplete-popupIndicator .MuiSvgIcon-root': {
          fontSize: 16
        },
        '& .MuiAutocomplete-popupIndicator': { p: 0.25 },
        flex: 1
      }}
      value={value}
      renderInput={(params) => (
        <TextField
          {...params}
          label={t(`details.spritesheet${category[0]!.toUpperCase()}${category.slice(1)}`)}
          size="small"
          slotProps={{
            input: {
              ...params.InputProps,
              startAdornment: (
                <>
                  <InputAdornment position="start">
                    <CategoryIcon sx={{ fontSize: 16 }} />
                  </InputAdornment>
                  {params.InputProps.startAdornment}
                </>
              ),
              endAdornment: (
                <>
                  {editing ? (
                    <>
                      <IconButton
                        aria-label={t('common.apply')}
                        disabled={!canSaveEdit}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onSaveEdit(category, name)}
                        size="small"
                        sx={{ p: 0.25 }}
                      >
                        <CheckRounded sx={{ fontSize: 16 }} />
                      </IconButton>
                      <IconButton
                        aria-label={t('common.cancel')}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onCancelEdit(category)}
                        size="small"
                        sx={{ p: 0.25 }}
                      >
                        <ClearRounded sx={{ fontSize: 16 }} />
                      </IconButton>
                    </>
                  ) : (
                    <>
                      {canSubmit && (
                        <IconButton
                          aria-label={t('details.addSpritesheetCategory')}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => onValueChange(category, name)}
                          size="small"
                          sx={{ p: 0.25 }}
                        >
                          <AddRounded sx={{ fontSize: 16 }} />
                        </IconButton>
                      )}
                      {focused && value && !canSubmit && (
                        <IconButton
                          aria-label={t('common.rename')}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => onEdit(category)}
                          size="small"
                          sx={{ p: 0.25 }}
                        >
                          <DriveFileRenameOutlineRounded sx={{ fontSize: 16 }} />
                        </IconButton>
                      )}
                    </>
                  )}
                  {params.InputProps.endAdornment}
                </>
              )
            }
          }}
        />
      )}
    />
  );
});

type AtlasImagesSectionProps = {
  checkedIds: ReadonlySet<number>;
  images: readonly ProjectContent[];
  onCheckedChange: (id: number, checked: boolean) => void;
  onSearchChange: (value: string) => void;
  projectPath: string;
  search: string;
};

const AtlasImagesSection = memo(function AtlasImagesSection({
  checkedIds,
  images,
  onCheckedChange,
  onSearchChange,
  projectPath,
  search
}: AtlasImagesSectionProps) {
  const { t } = useTranslation();

  return (
    <Box
      display="flex"
      flexDirection="column"
      minWidth={0}
      sx={{
        flex: { xs: '1 1 auto', md: '0 0 272px' },
        height: SPRITE_SECTION_HEIGHT,
        width: { xs: '100%', md: 272 }
      }}
    >
      <Paper
        component="section"
        elevation={0}
        sx={{
          bgcolor: 'grey.900',
          display: 'flex',
          flex: 1,
          flexDirection: 'column',
          minWidth: 0,
          overflow: 'hidden'
        }}
      >
        <TextField
          aria-label={t('details.searchImages')}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={t('details.searchImages')}
          size="small"
          slotProps={{
            input: {
              endAdornment: search && (
                <InputAdornment position="end">
                  <IconButton
                    aria-label={t('details.clearSearch')}
                    onClick={() => onSearchChange('')}
                    size="small"
                    sx={{ p: 0 }}
                  >
                    <ClearRounded sx={{ fontSize: 14 }} />
                  </IconButton>
                </InputAdornment>
              ),
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRounded sx={{ fontSize: 14 }} />
                </InputAdornment>
              )
            }
          }}
          sx={{
            '& .MuiInputAdornment-positionStart': { mr: 0.25 },
            '& .MuiInputBase-input': { fontSize: 10, py: 0.25 },
            '& .MuiInputBase-root': { height: 24, px: 0.5 },
            '& .MuiInputAdornment-root': { m: 0 },
            m: 1
          }}
          value={search}
        />
        <Box
          aria-label={t('details.atlasImages')}
          display="flex"
          flex={1}
          flexDirection="column"
          gap={1}
          overflow="auto"
          p={1}
          pr={0}
        >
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
});

type SelectedSpritesSectionProps = {
  contentById: Readonly<Record<number, ProjectContent>>;
  onDragStart: (id: number, event: Parameters<DragEventHandler<HTMLDivElement>>[0]) => void;
  onDrop: (id: number) => void;
  onRemove: (id: number) => void;
  onSelect: (id: number, event: Parameters<MouseEventHandler<HTMLDivElement>>[0]) => void;
  projectPath: string;
  selectedIds: ReadonlySet<number>;
  spriteIds: readonly number[];
};

const SelectedSpritesSection = memo(function SelectedSpritesSection({
  contentById,
  onDragStart,
  onDrop,
  onRemove,
  onSelect,
  projectPath,
  selectedIds,
  spriteIds
}: SelectedSpritesSectionProps) {
  const { t } = useTranslation();

  return (
    <Paper
      component="section"
      elevation={0}
      sx={{
        bgcolor: 'grey.900',
        display: 'flex',
        flex: { xs: '1 1 auto', md: '0 0 272px' },
        flexDirection: 'column',
        height: SPRITE_SECTION_HEIGHT,
        minWidth: 0,
        overflow: 'hidden',
        width: { xs: '100%', md: 272 }
      }}
    >
      <Box
        aria-label={t('details.selectedSprites')}
        display="flex"
        flex={1}
        flexDirection="column"
        gap={1}
        overflow="auto"
        p={1}
        pr={0}
      >
        {spriteIds.map((id) => {
          const image = contentById[id];
          return (
            image?.type === AssetType.Image && (
              <SpriteImage
                draggable
                image={image}
                key={id}
                onDragStart={onDragStart}
                onDrop={onDrop}
                onRemove={onRemove}
                onSelect={onSelect}
                projectPath={projectPath}
                selected={selectedIds.has(id)}
              />
            )
          );
        })}
      </Box>
    </Paper>
  );
});

type SpriteActionsSectionProps = {
  canMoveDown: boolean;
  canMoveUp: boolean;
  hasCheckedImages: boolean;
  onAddSprites: () => void;
  onMoveSprites: (direction: -1 | 1) => void;
};

/**
 * Keeps the image-list controls out of the category-input render path.  The
 * category fields update on every keystroke, whereas these controls only need
 * to update when the image/selection state changes.
 */
const SpriteActionsSection = memo(function SpriteActionsSection({
  canMoveDown,
  canMoveUp,
  hasCheckedImages,
  onAddSprites,
  onMoveSprites
}: SpriteActionsSectionProps) {
  const { t } = useTranslation();

  const moveUp = useCallback(() => onMoveSprites(-1), [onMoveSprites]);
  const moveDown = useCallback(() => onMoveSprites(1), [onMoveSprites]);

  return (
    <Box alignItems="center" display="flex" flexDirection="column" justifyContent="center" px={0.25}>
      <IconButton aria-label={t('details.addSpritesToSpritesheet')} disabled={!hasCheckedImages} onClick={onAddSprites}>
        <ArrowForwardRounded />
      </IconButton>
      <IconButton aria-label={t('details.moveSelectedSpritesUp')} disabled={!canMoveUp} onClick={moveUp}>
        <ArrowUpwardRounded />
      </IconButton>
      <IconButton aria-label={t('details.moveSelectedSpritesDown')} disabled={!canMoveDown} onClick={moveDown}>
        <ArrowDownwardRounded />
      </IconButton>
    </Box>
  );
});

type AnimationSettingsSectionProps = {
  animation?: AnimationData;
  character?: CharacterData;
  contentById: Readonly<Record<number, ProjectContent>>;
  onCharacterSizeChange: (axis: 'width' | 'height', value: number) => void;
  onAnimationOffsetChange: (axis: 'offsetX' | 'offsetY', value: number) => void;
  onFpsChange: (fps: number) => void;
  onFrameOffsetChange: (frameId: number, axis: 'offsetX' | 'offsetY', value: number) => void;
  onFrameSizesLoad: (width: number, height: number) => void;
  projectPath: string;
  selectedSpriteIds: ReadonlySet<number>;
};

const AnimationSettingsSection = memo(function AnimationSettingsSection({
  animation,
  character,
  contentById,
  onCharacterSizeChange,
  onAnimationOffsetChange,
  onFpsChange,
  onFrameOffsetChange,
  onFrameSizesLoad,
  projectPath,
  selectedSpriteIds
}: AnimationSettingsSectionProps) {
  const [playing, setPlaying] = useState(false);
  const [previewFrameIndex, setPreviewFrameIndex] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const frames = animation?.frames ?? [];
  const selectedFrame = frames.find((frame) => selectedSpriteIds.has(frame.spriteId));
  const selectedFrameIndex = selectedFrame ? frames.indexOf(selectedFrame) : -1;
  const previewFrame = frames[previewFrameIndex] ?? frames[0];
  const previewImage = previewFrame ? contentById[previewFrame.spriteId] : undefined;
  const characterWidth = character?.width ?? 0;
  const characterHeight = character?.height ?? 0;
  const previewScale = characterWidth && characterHeight ? 256 / Math.max(characterWidth, characterHeight) : 1;

  useEffect(() => {
    setPlaying(false);
    setPreviewFrameIndex(0);
  }, [animation?.id]);
  useEffect(() => {
    if (selectedFrameIndex < 0) return;
    setPlaying(false);
    setPreviewFrameIndex(selectedFrameIndex);
  }, [selectedFrameIndex]);
  useEffect(() => {
    if (!playing || frames.length < 2 || !animation?.fps) return;
    const interval = window.setInterval(
      () => setPreviewFrameIndex((current) => (current + 1) % frames.length),
      1000 / animation.fps
    );
    return () => window.clearInterval(interval);
  }, [animation?.fps, frames.length, playing]);
  useEffect(() => {
    if (!previewImage || previewImage.type !== AssetType.Image) {
      setPreviewUrl('');
      return;
    }
    let active = true;
    void loadPreviewUrl(projectPath, previewImage.id)
      .then((url) => {
        if (active) setPreviewUrl(url);
      })
      .catch(() => {
        if (active) setPreviewUrl('');
      });
    return () => {
      active = false;
    };
  }, [previewImage, projectPath]);
  useEffect(() => {
    let active = true;
    void Promise.all(
      frames.map(async (frame) => {
        const url = await loadPreviewUrl(projectPath, frame.spriteId);
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error('Could not load sprite dimensions.'));
          image.src = url;
        });
        return { height: image.naturalHeight, width: image.naturalWidth };
      })
    )
      .then((sizes) => {
        if (active && sizes.length)
          onFrameSizesLoad(
            Math.max(...sizes.map(({ width }) => width)),
            Math.max(...sizes.map(({ height }) => height))
          );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [frames, onFrameSizesLoad, projectPath]);

  const updateNumber = (value: string, update: (number: number) => void) => {
    const number = Number(value);
    if (Number.isFinite(number)) update(Math.trunc(number));
  };

  return (
    <Box
      component="section"
      sx={{
        bgcolor: 'background.paper',
        backgroundImage: 'var(--Paper-overlay)',
        display: 'flex',
        flex: { xs: '1 1 auto', md: '0 0 272px' },
        flexDirection: 'column',
        height: SPRITE_SECTION_HEIGHT,
        minWidth: 0,
        overflow: 'hidden',
        px: 1,
        width: { xs: '100%', md: 272 }
      }}
    >
      <Box
        alignItems="center"
        display="flex"
        height={256}
        justifyContent="center"
        mx="auto"
        overflow="hidden"
        position="relative"
        sx={{
          bgcolor: 'background.default',
          backgroundImage:
            'conic-gradient(rgba(255, 255, 255, 0.08) 25%, rgba(0, 0, 0, 0.08) 0 50%, rgba(255, 255, 255, 0.08) 0 75%, rgba(0, 0, 0, 0.08) 0)',
          backgroundSize: '16px 16px'
        }}
        width={256}
      >
        {characterWidth > 0 && characterHeight > 0 && (
          <Box
            sx={{
              border: 1,
              borderColor: 'primary.main',
              height: characterHeight,
              position: 'relative',
              transform: `scale(${previewScale})`,
              transformOrigin: 'center',
              width: characterWidth
            }}
          >
            {previewUrl && previewFrame && (
              <Box
                alt={previewImage?.name ?? ''}
                component="img"
                src={previewUrl}
                sx={{
                  imageRendering: 'pixelated',
                  left: (animation?.offsetX ?? 0) + previewFrame.offsetX,
                  position: 'absolute',
                  top: (animation?.offsetY ?? 0) + previewFrame.offsetY
                }}
              />
            )}
          </Box>
        )}
      </Box>
      <Box alignItems="center" display="flex" gap={0.5} mt={1} mx="auto" width={256}>
        <TextField
          disabled={!character}
          label="W"
          onChange={(event) => updateNumber(event.target.value, (value) => onCharacterSizeChange('width', value))}
          size="small"
          slotProps={{ htmlInput: { min: 1, step: 1 } }}
          type="number"
          value={character?.width ?? 0}
          sx={{ ...NUMBER_INPUT_SX, flex: 1, minWidth: 0 }}
        />
        <TextField
          disabled={!character}
          label="H"
          onChange={(event) => updateNumber(event.target.value, (value) => onCharacterSizeChange('height', value))}
          size="small"
          slotProps={{ htmlInput: { min: 1, step: 1 } }}
          type="number"
          value={character?.height ?? 0}
          sx={{ ...NUMBER_INPUT_SX, flex: 1, minWidth: 0 }}
        />
        <TextField
          disabled={!animation}
          label="FPS"
          onChange={(event) => updateNumber(event.target.value, onFpsChange)}
          size="small"
          slotProps={{ htmlInput: { min: 0, step: 1 } }}
          type="number"
          value={animation?.fps ?? 0}
          sx={{ ...NUMBER_INPUT_SX, flex: 1, minWidth: 0 }}
        />
        <IconButton
          aria-label={playing ? 'Pause animation' : 'Play animation'}
          disabled={!frames.length || !animation?.fps}
          onClick={() => setPlaying((current) => !current)}
        >
          {playing ? <PauseRounded /> : <PlayArrowRounded />}
        </IconButton>
      </Box>
      <Box alignItems="center" display="flex" gap={0.5} mt={1} mx="auto" width={256}>
        <TextField
          disabled={!animation}
          label="CX"
          onChange={(event) => updateNumber(event.target.value, (value) => onAnimationOffsetChange('offsetX', value))}
          size="small"
          slotProps={{ htmlInput: { step: 1 } }}
          type="number"
          value={animation?.offsetX ?? 0}
          sx={{ ...NUMBER_INPUT_SX, flex: 1, minWidth: 0 }}
        />
        <TextField
          disabled={!animation}
          label="CY"
          onChange={(event) => updateNumber(event.target.value, (value) => onAnimationOffsetChange('offsetY', value))}
          size="small"
          slotProps={{ htmlInput: { step: 1 } }}
          type="number"
          value={animation?.offsetY ?? 0}
          sx={{ ...NUMBER_INPUT_SX, flex: 1, minWidth: 0 }}
        />
        <TextField
          disabled={!selectedFrame}
          label="FX"
          onChange={(event) =>
            selectedFrame &&
            updateNumber(event.target.value, (value) => onFrameOffsetChange(selectedFrame.id, 'offsetX', value))
          }
          size="small"
          slotProps={{ htmlInput: { step: 1 } }}
          type="number"
          value={selectedFrame?.offsetX ?? 0}
          sx={{ ...NUMBER_INPUT_SX, flex: 1, minWidth: 0 }}
        />
        <TextField
          disabled={!selectedFrame}
          label="FY"
          onChange={(event) =>
            selectedFrame &&
            updateNumber(event.target.value, (value) => onFrameOffsetChange(selectedFrame.id, 'offsetY', value))
          }
          size="small"
          slotProps={{ htmlInput: { step: 1 } }}
          type="number"
          value={selectedFrame?.offsetY ?? 0}
          sx={{ ...NUMBER_INPUT_SX, flex: 1, minWidth: 0 }}
        />
      </Box>
    </Box>
  );
});

const ConfigureSpritesheetsDialogContent = ({ atlasIds, onClose }: Omit<ConfigureSpritesheetsDialogProps, 'open'>) => {
  const { t } = useTranslation();
  const { childrenIdsByParentId, contentById, projectPath } = useProjectStructure();
  const images = useMemo(
    () => getAtlasImages(atlasIds, childrenIdsByParentId, contentById),
    [atlasIds, childrenIdsByParentId, contentById]
  );
  const [checkedIds, setCheckedIds] = useState<readonly number[]>([]);
  const [characters, setCharacters] = useState<Characters>({});
  const [isLoading, setLoading] = useState(Boolean(window.manticore?.loadSpritesheets));
  const [isSaving, setSaving] = useState(false);
  const [selectedSpriteIds, setSelectedSpriteIds] = useState<ReadonlySet<number>>(new Set());
  const [spriteCategories, setSpriteCategories] = useState<Record<SpriteCategory, string | null>>({
    animation: null,
    character: null,
    skin: null
  });
  const [spriteCategoryInputs, setSpriteCategoryInputs] = useState<Record<SpriteCategory, string>>({
    animation: '',
    character: '',
    skin: ''
  });
  const [editingSpriteCategory, setEditingSpriteCategory] = useState<SpriteCategory | null>(null);
  const [search, setSearch] = useState('');
  const selectedSpriteAnchor = useRef<number | null>(null);
  const selectedSpriteIdsRef = useRef<ReadonlySet<number>>(new Set());
  const orderedSpriteIdsRef = useRef<readonly number[]>([]);
  const draggedSpriteIds = useRef<readonly number[]>([]);
  useEffect(() => {
    if (!window.manticore?.loadSpritesheets) return;
    let active = true;
    void window.manticore
      .loadSpritesheets(projectPath)
      .then(({ characters }) => {
        if (!active) return;
        const categories = getInitialSpriteCategories(characters);
        setCharacters(characters);
        setSpriteCategories(categories);
        setSpriteCategoryInputs({
          animation: categories.animation ?? '',
          character: categories.character ?? '',
          skin: categories.skin ?? ''
        });
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectPath]);
  useEffect(() => {
    selectedSpriteIdsRef.current = selectedSpriteIds;
  }, [selectedSpriteIds]);
  const selectedCharacter = spriteCategories.character ? characters[spriteCategories.character] : undefined;
  const selectedSkin =
    selectedCharacter && spriteCategories.skin ? selectedCharacter.skins[spriteCategories.skin] : undefined;
  const selectedAnimation =
    selectedSkin && spriteCategories.animation ? selectedSkin.animations[spriteCategories.animation] : undefined;
  const orderedSpriteIds = selectedAnimation?.frames.map((frame) => frame.spriteId) ?? [];
  useEffect(() => {
    orderedSpriteIdsRef.current = orderedSpriteIds;
  }, [orderedSpriteIds]);
  const visibleImages = useMemo(
    () => images.filter(({ name }) => name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())),
    [images, search]
  );
  const checkedIdSet = useMemo(() => new Set(checkedIds), [checkedIds]);

  const toggleImage = useCallback(
    (id: number, checked: boolean) =>
      setCheckedIds((current) => (checked ? current.concat(id) : current.filter((currentId) => currentId !== id))),
    []
  );
  const updateSpriteCategory = useCallback(
    (category: SpriteCategory, value: string | null) => {
      const nextValue = value?.trim() || null;
      if (!nextValue) {
        setSpriteCategories((current) => ({ ...current, [category]: null }));
        return;
      }

      if (category === 'character') {
        setCharacters((current) =>
          current[nextValue] ? current : { ...current, [nextValue]: createCharacter(nextId(current)) }
        );
        const character = characters[nextValue];
        const skinName = character && Object.keys(character.skins)[0] ? Object.keys(character.skins)[0]! : DEFAULT_SKIN;
        const animationName =
          character?.skins[skinName] && Object.keys(character.skins[skinName].animations)[0]
            ? Object.keys(character.skins[skinName].animations)[0]!
            : DEFAULT_ANIMATION;
        setSpriteCategories({ animation: animationName, character: nextValue, skin: skinName });
        setSpriteCategoryInputs({ animation: animationName, character: nextValue, skin: skinName });
        setSelectedSpriteIds(new Set());
        selectedSpriteAnchor.current = null;
        return;
      }

      const characterName = spriteCategories.character;
      if (!characterName) return;
      if (category === 'skin') {
        setCharacters((current) => {
          const character = current[characterName];
          if (!character || character.skins[nextValue]) return current;
          const animationNames = Object.keys(
            Object.values(character.skins)[0]?.animations ?? { [DEFAULT_ANIMATION]: undefined }
          );
          const id = nextId(current);
          const animations = Object.fromEntries(
            animationNames.map((name, index) => [
              name,
              { fps: 0, frames: [], id: id + index + 1, offsetX: 0, offsetY: 0 }
            ])
          );
          return {
            ...current,
            [characterName]: { ...character, skins: { ...character.skins, [nextValue]: { animations, id } } }
          };
        });
        const animationName = selectedAnimation ? spriteCategories.animation! : DEFAULT_ANIMATION;
        setSpriteCategories({ animation: animationName, character: characterName, skin: nextValue });
        setSpriteCategoryInputs({ animation: animationName, character: characterName, skin: nextValue });
      } else {
        setCharacters((current) => {
          const character = current[characterName];
          if (!character || Object.values(character.skins).some((skin) => skin.animations[nextValue])) return current;
          let id = nextId(current);
          const skins = Object.fromEntries(
            Object.entries(character.skins).map(([skinName, skin]) => {
              const animation = { fps: 0, frames: [], id: id++, offsetX: 0, offsetY: 0 };
              return [skinName, { ...skin, animations: { ...skin.animations, [nextValue]: animation } }];
            })
          );
          return { ...current, [characterName]: { ...character, skins } };
        });
        setSpriteCategories((current) => ({ ...current, animation: nextValue }));
        setSpriteCategoryInputs((current) => ({ ...current, animation: nextValue }));
      }
      setSelectedSpriteIds(new Set());
      selectedSpriteAnchor.current = null;
    },
    [characters, selectedAnimation, spriteCategories.animation, spriteCategories.character]
  );
  const selectSpriteCategory = useCallback(
    (category: SpriteCategory, value: string | null) => {
      updateSpriteCategory(category, value);
      setSpriteCategoryInputs((current) => ({ ...current, [category]: value ?? '' }));
      setEditingSpriteCategory(null);
    },
    [updateSpriteCategory]
  );
  const updateSpriteCategoryInput = useCallback((category: SpriteCategory, value: string) => {
    setSpriteCategoryInputs((current) => ({ ...current, [category]: value }));
  }, []);
  const editSpriteCategory = useCallback(
    (category: SpriteCategory) => {
      const value = spriteCategories[category];
      if (!value) return;
      setSpriteCategoryInputs((current) => ({ ...current, [category]: value }));
      setEditingSpriteCategory(category);
    },
    [spriteCategories]
  );
  const cancelSpriteCategoryEdit = useCallback(
    (category: SpriteCategory) => {
      setSpriteCategoryInputs((current) => ({ ...current, [category]: spriteCategories[category] ?? '' }));
      setEditingSpriteCategory(null);
    },
    [spriteCategories]
  );
  const renameSpriteCategory = useCallback(
    (category: SpriteCategory, value: string) => {
      const nextValue = value.trim();
      const currentValue = spriteCategories[category];
      if (!currentValue || !nextValue || nextValue === currentValue) return;

      if (category === 'character') {
        if (characters[nextValue]) return;
        setCharacters((current) => {
          if (!current[currentValue] || current[nextValue]) return current;
          const { [currentValue]: character, ...remaining } = current;
          return { ...remaining, [nextValue]: character };
        });
        setSpriteCategories((current) => ({ ...current, character: nextValue }));
        setSpriteCategoryInputs((current) => ({ ...current, character: nextValue }));
        setEditingSpriteCategory(null);
        return;
      }

      const characterName = spriteCategories.character;
      if (!characterName) return;
      if (category === 'skin') {
        if (selectedCharacter?.skins[nextValue]) return;
        setCharacters((current) => {
          const character = current[characterName];
          if (!character?.skins[currentValue] || character.skins[nextValue]) return current;
          const { [currentValue]: skin, ...remainingSkins } = character.skins;
          return { ...current, [characterName]: { ...character, skins: { ...remainingSkins, [nextValue]: skin } } };
        });
        setSpriteCategories((current) => ({ ...current, skin: nextValue }));
        setSpriteCategoryInputs((current) => ({ ...current, skin: nextValue }));
        setEditingSpriteCategory(null);
        return;
      }

      if (Object.values(selectedCharacter?.skins ?? {}).some((skin) => skin.animations[nextValue])) return;
      setCharacters((current) => {
        const character = current[characterName];
        if (!character || Object.values(character.skins).some((skin) => skin.animations[nextValue])) return current;
        const skins = Object.fromEntries(
          Object.entries(character.skins).map(([skinName, skin]) => {
            const { [currentValue]: animation, ...remainingAnimations } = skin.animations;
            return [
              skinName,
              animation ? { ...skin, animations: { ...remainingAnimations, [nextValue]: animation } } : skin
            ];
          })
        );
        return { ...current, [characterName]: { ...character, skins } };
      });
      setSpriteCategories((current) => ({ ...current, animation: nextValue }));
      setSpriteCategoryInputs((current) => ({ ...current, animation: nextValue }));
      setEditingSpriteCategory(null);
    },
    [characters, selectedCharacter, spriteCategories]
  );
  const updateSelectedAnimation = useCallback(
    (update: (animation: AnimationData) => AnimationData) => {
      const { animation, character, skin } = spriteCategories;
      if (!animation || !character || !skin) return;
      setCharacters((current) => {
        const selectedCharacter = current[character];
        const selectedSkin = selectedCharacter?.skins[skin];
        const selectedAnimation = selectedSkin?.animations[animation];
        if (!selectedCharacter || !selectedSkin || !selectedAnimation) return current;
        return {
          ...current,
          [character]: {
            ...selectedCharacter,
            skins: {
              ...selectedCharacter.skins,
              [skin]: {
                ...selectedSkin,
                animations: { ...selectedSkin.animations, [animation]: update(selectedAnimation) }
              }
            }
          }
        };
      });
    },
    [spriteCategories]
  );
  const updateAnimationFps = useCallback(
    (fps: number) => {
      updateSelectedAnimation((animation) => ({ ...animation, fps: Math.max(0, Math.min(65535, fps)) }));
    },
    [updateSelectedAnimation]
  );
  const updateSelectedCharacter = useCallback(
    (update: (character: CharacterData) => CharacterData) => {
      const characterName = spriteCategories.character;
      if (!characterName) return;
      setCharacters((current) => {
        const character = current[characterName];
        return character ? { ...current, [characterName]: update(character) } : current;
      });
    },
    [spriteCategories.character]
  );
  const updateCharacterSize = useCallback(
    (axis: 'width' | 'height', value: number) => {
      updateSelectedCharacter((character) => ({ ...character, [axis]: Math.max(1, Math.min(65535, value)) }));
    },
    [updateSelectedCharacter]
  );
  const updateAnimationOffset = useCallback(
    (axis: 'offsetX' | 'offsetY', value: number) => {
      updateSelectedAnimation((animation) => ({ ...animation, [axis]: Math.max(-32768, Math.min(32767, value)) }));
    },
    [updateSelectedAnimation]
  );
  const initializeCharacterSize = useCallback(
    (width: number, height: number) => {
      updateSelectedCharacter((character) => ({
        ...character,
        height: character.height || Math.min(65535, height),
        width: character.width || Math.min(65535, width)
      }));
    },
    [updateSelectedCharacter]
  );
  const updateFrameOffset = useCallback(
    (frameId: number, axis: 'offsetX' | 'offsetY', value: number) => {
      const offset = Math.max(-32768, Math.min(32767, value));
      updateSelectedAnimation((animation) => ({
        ...animation,
        frames: animation.frames.map((frame) => (frame.id === frameId ? { ...frame, [axis]: offset } : frame))
      }));
    },
    [updateSelectedAnimation]
  );
  const moveSelected = useCallback(() => {
    updateSelectedAnimation((animation) => {
      let frameId = nextId(characters);
      return {
        ...animation,
        frames: animation.frames.concat(
          checkedIds
            .filter((id) => !animation.frames.some((frame) => frame.spriteId === id))
            .map((spriteId) => ({
              id: frameId++,
              offsetX: 0,
              offsetY: 0,
              spriteId
            }))
        )
      };
    });
    setCheckedIds([]);
  }, [characters, checkedIds, updateSelectedAnimation]);
  const selectSprite = useCallback((id: number, event: Parameters<MouseEventHandler<HTMLDivElement>>[0]) => {
    const orderedIds = orderedSpriteIdsRef.current;
    const currentIndex = orderedIds.indexOf(id);
    if (currentIndex < 0) return;

    if (event.shiftKey && selectedSpriteAnchor.current != null) {
      const anchorIndex = orderedIds.indexOf(selectedSpriteAnchor.current);
      if (anchorIndex >= 0) {
        const range = orderedIds.slice(Math.min(anchorIndex, currentIndex), Math.max(anchorIndex, currentIndex) + 1);
        setSelectedSpriteIds((current) => {
          const next = event.ctrlKey || event.metaKey ? new Set([...current, ...range]) : new Set(range);
          selectedSpriteIdsRef.current = next;
          return next;
        });
        return;
      }
    }

    selectedSpriteAnchor.current = id;
    setSelectedSpriteIds((current) => {
      if (!(event.ctrlKey || event.metaKey)) {
        const next = new Set([id]);
        selectedSpriteIdsRef.current = next;
        return next;
      }
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      selectedSpriteIdsRef.current = next;
      return next;
    });
  }, []);
  const startSpriteDrag = useCallback((id: number, event: Parameters<DragEventHandler<HTMLDivElement>>[0]) => {
    const selectedIds = selectedSpriteIdsRef.current;
    const ids = selectedIds.has(id) ? [...selectedIds] : [id];
    draggedSpriteIds.current = ids;
    event.dataTransfer.effectAllowed = 'move';
    if (!selectedIds.has(id)) {
      selectedSpriteAnchor.current = id;
      const next = new Set(ids);
      selectedSpriteIdsRef.current = next;
      setSelectedSpriteIds(next);
    }
  }, []);
  const dropSprite = useCallback(
    (targetId: number) => {
      const draggedIdSet = new Set(draggedSpriteIds.current);
      if (draggedIdSet.has(targetId)) return;
      updateSelectedAnimation((animation) => {
        const dragged = animation.frames.filter((frame) => draggedIdSet.has(frame.spriteId));
        const remaining = animation.frames.filter((frame) => !draggedIdSet.has(frame.spriteId));
        const targetIndex = remaining.findIndex((frame) => frame.spriteId === targetId);
        return targetIndex < 0
          ? animation
          : { ...animation, frames: [...remaining.slice(0, targetIndex), ...dragged, ...remaining.slice(targetIndex)] };
      });
      draggedSpriteIds.current = [];
    },
    [updateSelectedAnimation]
  );
  const removeSprite = useCallback(
    (id: number) => {
      updateSelectedAnimation((animation) => ({
        ...animation,
        frames: animation.frames.filter((frame) => frame.spriteId !== id)
      }));
      setSelectedSpriteIds((current) => {
        if (!current.has(id)) return current;
        const next = new Set(current);
        next.delete(id);
        selectedSpriteIdsRef.current = next;
        return next;
      });
      if (selectedSpriteAnchor.current === id) selectedSpriteAnchor.current = null;
    },
    [updateSelectedAnimation]
  );
  const moveSelectedSprites = useCallback(
    (direction: -1 | 1) => {
      const selectedIds = selectedSpriteIdsRef.current;
      updateSelectedAnimation((animation) => {
        const next = [...animation.frames];
        if (direction < 0) {
          for (let index = 1; index < next.length; index++) {
            if (selectedIds.has(next[index]!.spriteId) && !selectedIds.has(next[index - 1]!.spriteId))
              [next[index], next[index - 1]] = [next[index - 1]!, next[index]!];
          }
        } else {
          for (let index = next.length - 2; index >= 0; index--) {
            if (selectedIds.has(next[index]!.spriteId) && !selectedIds.has(next[index + 1]!.spriteId))
              [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
          }
        }
        return { ...animation, frames: next };
      });
    },
    [updateSelectedAnimation]
  );
  const canMoveSelectedUp = orderedSpriteIds.some(
    (id, index) => index > 0 && selectedSpriteIds.has(id) && !selectedSpriteIds.has(orderedSpriteIds[index - 1]!)
  );
  const canMoveSelectedDown = orderedSpriteIds.some(
    (id, index) =>
      index < orderedSpriteIds.length - 1 &&
      selectedSpriteIds.has(id) &&
      !selectedSpriteIds.has(orderedSpriteIds[index + 1]!)
  );
  const saveSpritesheets = useCallback(async () => {
    if (!window.manticore?.saveSpritesheets) return;
    setSaving(true);
    try {
      const spritesheets: ProjectSpritesheets = { characters };
      await window.manticore.saveSpritesheets(projectPath, spritesheets);
      onClose();
    } finally {
      setSaving(false);
    }
  }, [characters, onClose, projectPath]);

  return (
    <Dialog maxWidth={false} onClose={onClose} open>
      <DialogTitle>{t('details.configureSpritesheets')}</DialogTitle>
      <DialogContent sx={{ overflowY: 'visible' }}>
        <Box display="flex" flexDirection="column" gap={1}>
          <Box display="flex" gap={1} sx={{ flexDirection: { xs: 'column', md: 'row' }, width: '100%' }}>
            {(['character', 'skin', 'animation'] as const).map((category) => (
              <SpriteCategorySelect
                category={category}
                disabled={category !== 'character' && !selectedCharacter}
                editing={editingSpriteCategory === category}
                inputValue={spriteCategoryInputs[category]}
                key={category}
                onCancelEdit={cancelSpriteCategoryEdit}
                onEdit={editSpriteCategory}
                onInputChange={updateSpriteCategoryInput}
                onSaveEdit={renameSpriteCategory}
                onValueChange={selectSpriteCategory}
                options={
                  category === 'character'
                    ? Object.keys(characters)
                    : category === 'skin'
                      ? Object.keys(selectedCharacter?.skins ?? {})
                      : Object.keys(selectedSkin?.animations ?? {})
                }
                value={spriteCategories[category]}
              />
            ))}
          </Box>
          <Box
            alignItems="stretch"
            aria-disabled={!selectedAnimation}
            display="flex"
            rowGap={2}
            sx={{
              flexDirection: { xs: 'column', md: 'row' },
              opacity: selectedAnimation ? 1 : 0.5,
              pointerEvents: selectedAnimation ? 'auto' : 'none'
            }}
          >
            <AtlasImagesSection
              checkedIds={checkedIdSet}
              images={visibleImages}
              onCheckedChange={toggleImage}
              onSearchChange={setSearch}
              projectPath={projectPath}
              search={search}
            />
            <SpriteActionsSection
              canMoveDown={canMoveSelectedDown}
              canMoveUp={canMoveSelectedUp}
              hasCheckedImages={Boolean(checkedIds.length)}
              onAddSprites={moveSelected}
              onMoveSprites={moveSelectedSprites}
            />
            <SelectedSpritesSection
              contentById={contentById}
              onDragStart={startSpriteDrag}
              onDrop={dropSprite}
              onRemove={removeSprite}
              onSelect={selectSprite}
              projectPath={projectPath}
              selectedIds={selectedSpriteIds}
              spriteIds={orderedSpriteIds}
            />
            <AnimationSettingsSection
              animation={selectedAnimation}
              character={selectedCharacter}
              contentById={contentById}
              onCharacterSizeChange={updateCharacterSize}
              onAnimationOffsetChange={updateAnimationOffset}
              onFpsChange={updateAnimationFps}
              onFrameOffsetChange={updateFrameOffset}
              onFrameSizesLoad={initializeCharacterSize}
              projectPath={projectPath}
              selectedSpriteIds={selectedSpriteIds}
            />
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          disabled={isLoading || isSaving || !window.manticore?.saveSpritesheets}
          loading={isSaving}
          onClick={saveSpritesheets}
          variant="contained"
        >
          {t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

const ConfigureSpritesheetsDialog = ({ atlasIds, onClose, open }: ConfigureSpritesheetsDialogProps) =>
  open ? <ConfigureSpritesheetsDialogContent atlasIds={atlasIds} onClose={onClose} /> : null;

export default memo(ConfigureSpritesheetsDialog);
