import { getAtlasNames, type GlyphGroup } from '@bitmap-font/store/glyph-groups';
import type { FC } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { charsetLabel } from '../charset-label';

import MainView from './main-view';
import { useCombinedFontPreview } from './main-view/use-combined-font-preview';
import Preview from './preview';
import type { Controls, Workspace } from './reducer';

type Props = Controls & {
  groups: GlyphGroup[];
  workspace: Workspace;
  reportPreview?: (done: number, total: number) => void;
};

const WorkSpaceView: FC<Props> = ({ groups, workspace, dispatch, reportPreview }) => {
  const { t } = useTranslation();
  const { font, error } = useCombinedFontPreview(groups, reportPreview);
  const {
    selectedAtlas,
    atlas,
    isDarkBg,
    preview,
    showBaselines,
    selectLetter,
    selectNextLetter,
    previewSize,
    isPreviewDark
  } = workspace;
  const selectAtlas = (_: unknown, name: string) => dispatch({ type: 'select-atlas', name });
  const atlasNames = getAtlasNames(groups);
  const activeAtlas = atlasNames.includes(selectedAtlas) ? selectedAtlas : 'Latin';
  const atlasIndex = font?.atlasNames.indexOf(activeAtlas) ?? 0;

  return (
    <>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
        <Tabs
          value={activeAtlas}
          onChange={selectAtlas}
          variant="scrollable"
          sx={{ minHeight: 34, bgcolor: 'background.paper' }}
          slotProps={{ indicator: { hidden: true } }}
        >
          {atlasNames.map((name) => (
            <Tab
              key={name}
              value={name}
              label={charsetLabel(t, name)}
              sx={{
                minHeight: 34,
                minWidth: 80,
                textTransform: 'none',
                color: 'text.secondary',
                '&.Mui-selected': { color: '#fff', bgcolor: 'background.default' }
              }}
            />
          ))}
        </Tabs>
        <MainView
          transform={atlas}
          isDarkBg={isDarkBg}
          dispatch={dispatch}
          font={font}
          error={error}
          atlasIndex={Math.max(0, atlasIndex)}
          atlasName={activeAtlas}
        />
      </Box>
      <Preview
        preview={preview}
        showBaselines={showBaselines}
        selectLetter={selectLetter}
        selectNextLetter={selectNextLetter}
        previewSize={previewSize}
        isPreviewDark={isPreviewDark}
        dispatch={dispatch}
        font={font}
        error={error}
      />
    </>
  );
};

export default WorkSpaceView;
