import type { ProjectContent } from '@manticore/project/types';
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
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import PreviewRounded from '@mui/icons-material/PreviewRounded';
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

const SPRITE_CATEGORY_ICON = {
  animation: AnimationIcon,
  character: CharacterIcon,
  skin: SkinIcon
};

const SPRITE_SECTION_HEIGHT = 384;

type SpriteCategorySelectProps = {
  category: SpriteCategory;
  inputValue: string;
  onInputChange: (category: SpriteCategory, value: string) => void;
  onValueChange: (category: SpriteCategory, value: string | null) => void;
  options: readonly string[];
  value: string | null;
};

const SpriteCategorySelect = memo(function SpriteCategorySelect({
  category,
  inputValue,
  onInputChange,
  onValueChange,
  options,
  value
}: SpriteCategorySelectProps) {
  const { t } = useTranslation();
  const name = inputValue.trim();
  const canSubmit = Boolean(name) && !options.includes(name);
  const CategoryIcon = SPRITE_CATEGORY_ICON[category];

  return (
    <Autocomplete
      freeSolo
      inputValue={inputValue}
      onChange={(_event, nextValue) => onValueChange(category, nextValue)}
      onInputChange={(_event, nextValue) => onInputChange(category, nextValue)}
      options={options}
      size="small"
      sx={{ flex: 1 }}
      value={value}
      renderInput={(params) => (
        <TextField
          {...params}
          label={t(`details.spritesheet${category[0]!.toUpperCase()}${category.slice(1)}`)}
          slotProps={{
            input: {
              ...params.InputProps,
              startAdornment: (
                <>
                  <InputAdornment position="start">
                    <CategoryIcon fontSize="small" />
                  </InputAdornment>
                  {params.InputProps.startAdornment}
                </>
              ),
              endAdornment: (
                <>
                  <IconButton
                    aria-label={t('details.addSpritesheetCategory')}
                    onClick={() => onValueChange(category, name)}
                    size="small"
                    sx={{ visibility: canSubmit ? 'visible' : 'hidden' }}
                  >
                    <AddRounded fontSize="small" />
                  </IconButton>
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
        flex: { xs: '1 1 auto', md: '0 0 33.333%' },
        height: SPRITE_SECTION_HEIGHT,
        width: { xs: '100%', md: '33.333%' }
      }}
    >
      <Paper
        component="section"
        elevation={0}
        sx={{ bgcolor: 'grey.900', display: 'flex', flex: 1, flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}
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
        flex: { xs: '1 1 auto', md: '0 0 33.333%' },
        flexDirection: 'column',
        height: SPRITE_SECTION_HEIGHT,
        minWidth: 0,
        overflow: 'hidden',
        width: { xs: '100%', md: '33.333%' }
      }}
    >
      <Typography component="h2" mb={1} variant="subtitle1">
        {t('details.selectedSprites')}
      </Typography>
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

const ConfigureSpritesheetsDialogContent = ({ atlasIds, onClose }: Omit<ConfigureSpritesheetsDialogProps, 'open'>) => {
  const { t } = useTranslation();
  const { childrenIdsByParentId, contentById, projectPath } = useProjectStructure();
  const images = useMemo(
    () => getAtlasImages(atlasIds, childrenIdsByParentId, contentById),
    [atlasIds, childrenIdsByParentId, contentById]
  );
  const [checkedIds, setCheckedIds] = useState<readonly number[]>([]);
  const [orderedSpriteIds, setOrderedSpriteIds] = useState<readonly number[]>([]);
  const [selectedSpriteIds, setSelectedSpriteIds] = useState<ReadonlySet<number>>(new Set());
  const [spriteCategoryOptions, setSpriteCategoryOptions] = useState<Record<SpriteCategory, readonly string[]>>({
    animation: [],
    character: [],
    skin: []
  });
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
  const [search, setSearch] = useState('');
  const selectedSpriteAnchor = useRef<number | null>(null);
  const selectedSpriteIdsRef = useRef<ReadonlySet<number>>(new Set());
  const orderedSpriteIdsRef = useRef<readonly number[]>([]);
  const draggedSpriteIds = useRef<readonly number[]>([]);
  useEffect(() => {
    selectedSpriteIdsRef.current = selectedSpriteIds;
  }, [selectedSpriteIds]);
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
  const updateSpriteCategory = useCallback((category: SpriteCategory, value: string | null) => {
    const nextValue = value?.trim() || null;
    setSpriteCategories((current) => ({ ...current, [category]: nextValue }));
    if (!nextValue) return;
    setSpriteCategoryOptions((current) => ({
      ...current,
      [category]: current[category].includes(nextValue) ? current[category] : current[category].concat(nextValue)
    }));
  }, []);
  const selectSpriteCategory = useCallback(
    (category: SpriteCategory, value: string | null) => {
      updateSpriteCategory(category, value);
      setSpriteCategoryInputs((current) => ({ ...current, [category]: value ?? '' }));
    },
    [updateSpriteCategory]
  );
  const updateSpriteCategoryInput = useCallback((category: SpriteCategory, value: string) => {
    setSpriteCategoryInputs((current) => ({ ...current, [category]: value }));
  }, []);
  const moveSelected = useCallback(() => {
    setOrderedSpriteIds((current) => current.concat(checkedIds.filter((id) => !current.includes(id))));
    setCheckedIds([]);
  }, [checkedIds]);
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
  const dropSprite = useCallback((targetId: number) => {
    const draggedIdSet = new Set(draggedSpriteIds.current);
    if (draggedIdSet.has(targetId)) return;
    setOrderedSpriteIds((current) => {
      const dragged = current.filter((id) => draggedIdSet.has(id));
      const remaining = current.filter((id) => !draggedIdSet.has(id));
      const targetIndex = remaining.indexOf(targetId);
      return targetIndex < 0
        ? current
        : [...remaining.slice(0, targetIndex), ...dragged, ...remaining.slice(targetIndex)];
    });
    draggedSpriteIds.current = [];
  }, []);
  const removeSprite = useCallback((id: number) => {
    setOrderedSpriteIds((current) => {
      const next = current.filter((currentId) => currentId !== id);
      orderedSpriteIdsRef.current = next;
      return next;
    });
    setSelectedSpriteIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      selectedSpriteIdsRef.current = next;
      return next;
    });
    if (selectedSpriteAnchor.current === id) selectedSpriteAnchor.current = null;
  }, []);
  const moveSelectedSprites = useCallback((direction: -1 | 1) => {
    const selectedIds = selectedSpriteIdsRef.current;
    setOrderedSpriteIds((current) => {
      const next = [...current];
      if (direction < 0) {
        for (let index = 1; index < next.length; index++) {
          if (selectedIds.has(next[index]!) && !selectedIds.has(next[index - 1]!))
            [next[index], next[index - 1]] = [next[index - 1]!, next[index]!];
        }
      } else {
        for (let index = next.length - 2; index >= 0; index--) {
          if (selectedIds.has(next[index]!) && !selectedIds.has(next[index + 1]!))
            [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
        }
      }
      orderedSpriteIdsRef.current = next;
      return next;
    });
  }, []);
  const canMoveSelectedUp = orderedSpriteIds.some(
    (id, index) => index > 0 && selectedSpriteIds.has(id) && !selectedSpriteIds.has(orderedSpriteIds[index - 1]!)
  );
  const canMoveSelectedDown = orderedSpriteIds.some(
    (id, index) =>
      index < orderedSpriteIds.length - 1 &&
      selectedSpriteIds.has(id) &&
      !selectedSpriteIds.has(orderedSpriteIds[index + 1]!)
  );

  return (
    <Dialog fullWidth maxWidth="lg" onClose={onClose} open>
      <DialogTitle>{t('details.configureSpritesheets')}</DialogTitle>
      <DialogContent sx={{ overflowY: 'visible' }}>
        <Box display="flex" flexDirection="column" gap={1}>
          <Box display="flex" gap={1} sx={{ flexDirection: { xs: 'column', md: 'row' } }}>
            {(['character', 'skin', 'animation'] as const).map((category) => (
              <SpriteCategorySelect
                category={category}
                inputValue={spriteCategoryInputs[category]}
                key={category}
                onInputChange={updateSpriteCategoryInput}
                onValueChange={selectSpriteCategory}
                options={spriteCategoryOptions[category]}
                value={spriteCategories[category]}
              />
            ))}
          </Box>
          <Box alignItems="stretch" display="flex" rowGap={2} sx={{ flexDirection: { xs: 'column', md: 'row' } }}>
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
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </DialogActions>
    </Dialog>
  );
};

const ConfigureSpritesheetsDialog = ({ atlasIds, onClose, open }: ConfigureSpritesheetsDialogProps) =>
  open ? <ConfigureSpritesheetsDialogContent atlasIds={atlasIds} onClose={onClose} /> : null;

export default memo(ConfigureSpritesheetsDialog);
