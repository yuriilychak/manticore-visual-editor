import { type ChangeEventHandler, memo, useState } from 'react';

import { Box, IconButton } from '@mui/material';

import { withLocalizedProps } from '../../../../../../../../localization';
import { ProjectItemId } from '../../../../../../constants';

import AnimationPreview from './animation-preview';
import { ANIMATION_SETTINGS_SX, PAUSED_CONFIG, PLAYING_CONFIG } from './constants';
import { getInputValues } from './helpers';
import SettingsInputRow from './settings-input-row';
import type { AnimationSettingsSectionProps } from './types';

const ANIMATION_SETTINGS_LOCALE_KEYS = {
  pauseAnimationLabel: 'details.pauseAnimation',
  playAnimationLabel: 'details.playAnimation'
};

type LocalizedAnimationSettingsSectionProps = AnimationSettingsSectionProps & {
  pauseAnimationLabel: string;
  playAnimationLabel: string;
};

const AnimationSettingsSection = ({
  animation,
  character,
  contentById,
  onSettingChange,
  pauseAnimationLabel,
  playAnimationLabel,
  projectPath,
  selectedFrameIndex
}: LocalizedAnimationSettingsSectionProps) => {
  const [playing, setPlaying] = useState(false);
  const frames = animation?.frames ?? [];
  const selectedFrame = frames[selectedFrameIndex];
  const selectedFrameId = selectedFrame?.id ?? ProjectItemId.Empty;
  const inputValues = getInputValues(animation, character, selectedFrame);
  const { PlayIcon } = playing ? PLAYING_CONFIG : PAUSED_CONFIG;
  const playButtonLabel = playing ? pauseAnimationLabel : playAnimationLabel;
  const playButtonDisabled = !frames.length || !animation?.fps;

  const handlePlayToggle = () => setPlaying((current) => !current);

  const handleSettingChange: ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement> = (event) => {
    const value = Number(event.target.value);
    if (Number.isFinite(value)) onSettingChange(event.target.id, Math.trunc(value), selectedFrameId);
  };

  return (
    <Box
      component="section"
      sx={ANIMATION_SETTINGS_SX.root}
    >
      <AnimationPreview
        contentById={contentById}
        frames={frames}
        inputValues={inputValues}
        playing={playing}
        projectPath={projectPath}
        selectedFrameIndex={selectedFrameIndex}
      />
      <Box sx={ANIMATION_SETTINGS_SX.settingsRow}>
        <SettingsInputRow
          disabled={!animation}
          isPositive
          onChange={handleSettingChange}
          values={inputValues}
        />
        <IconButton
          aria-label={playButtonLabel}
          disabled={playButtonDisabled}
          onClick={handlePlayToggle}
        >
          <PlayIcon />
        </IconButton>
      </Box>
      <Box sx={ANIMATION_SETTINGS_SX.settingsRow}>
        <SettingsInputRow
          disabled={!selectedFrame}
          onChange={handleSettingChange}
          values={inputValues}
        />
      </Box>
    </Box>
  );
};

const LocalizedAnimationSettingsSection = withLocalizedProps(ANIMATION_SETTINGS_LOCALE_KEYS)(AnimationSettingsSection);

export default memo(LocalizedAnimationSettingsSection);
