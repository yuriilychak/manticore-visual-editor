import { Alert, Box, Button, DialogActions, DialogContent } from '@mui/material';

import { withLocalizedProps } from '../../../../../../../localization';

import AnimationSettingsSection from './animation-settings-section';
import AtlasImagesSection from './atlas-images-section';
import { CONFIGURE_SPRITESHEETS_CONTENT_LOCALE_KEYS } from './constants';
import SelectedSpritesSection from './selected-sprites-section';
import SpriteActionsSection from './sprite-actions-section';
import SpriteCategorySelect from './sprite-category-select';
import { useConfigureSpritesheetsDialogContent } from './use-configure-spritesheets-dialog-content';

type ConfigureSpritesheetsDialogContentProps = {
  atlasId: number;
  cancelLabel: string;
  loadError: string;
  saveError: string;
  onClose: () => void;
  saveLabel: string;
};

const ConfigureSpritesheetsDialogContent = ({
  atlasId,
  cancelLabel,
  loadError,
  saveError,
  onClose,
  saveLabel
}: ConfigureSpritesheetsDialogContentProps) => {
  const {
    canSave,
    failure,
    canMoveSelectedDown,
    canMoveSelectedUp,
    cancelSpriteCategoryEdit,
    dropSprite,
    editSpriteCategory,
    moveSelected,
    moveSelectedSprites,
    removeSprite,
    renameSpriteCategory,
    saveSpritesheets,
    selectSprite,
    selectSpriteCategory,
    startSpriteDrag,
    toggleImage,
    updateSetting,
    updateSpriteCategoryInput,
    ...state
  } = useConfigureSpritesheetsDialogContent({ atlasId, onClose });
  const {
    checkedIds,
    checkedIdSet,
    characters,
    contentById,
    editingSpriteCategory,
    isLoading,
    isSaving,
    projectPath,
    search,
    selectedAnimation,
    selectedCharacter,
    selectedSkin,
    selectedSpriteIds,
    setSearch,
    spriteCategories,
    spriteCategoryInputs,
    visibleImages,
    orderedSpriteIds
  } = state;
  const selectedFrameIndex = selectedAnimation?.frames.findIndex((frame) => selectedSpriteIds.has(frame.spriteId)) ?? -1;
  return (
    <>
      <DialogContent sx={{ overflowY: 'visible' }}>
        {failure && <Alert severity="error">{failure === 'load' ? loadError : saveError}</Alert>}
        <Box inert={isLoading || isSaving || failure === 'load'} display="flex" flexDirection="column" gap={1}>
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
              key={`${selectedAnimation?.id}-${selectedFrameIndex}-${selectedAnimation?.frames[selectedFrameIndex]?.id}`}
              animation={selectedAnimation}
              character={selectedCharacter}
              contentById={contentById}
              onSettingChange={updateSetting}
              projectPath={projectPath}
              selectedFrameIndex={selectedFrameIndex}
            />
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{cancelLabel}</Button>
        <Button
          disabled={!canSave}
          loading={isSaving}
          onClick={saveSpritesheets}
          variant="contained"
        >
          {saveLabel}
        </Button>
      </DialogActions>
    </>
  );
};

const LocalizedConfigureSpritesheetsDialogContent = withLocalizedProps(CONFIGURE_SPRITESHEETS_CONTENT_LOCALE_KEYS)(ConfigureSpritesheetsDialogContent);

export default LocalizedConfigureSpritesheetsDialogContent;
