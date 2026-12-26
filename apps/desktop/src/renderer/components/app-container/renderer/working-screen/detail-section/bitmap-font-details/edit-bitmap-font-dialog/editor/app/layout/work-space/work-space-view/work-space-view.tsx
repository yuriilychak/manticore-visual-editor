import type { FC } from 'react';
import { useGlyphGroups } from 'src/store/legend';
import { getAtlasNames } from 'src/store/legend/glyph-groups';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import MainView from '../modules/main-view';
import { useCombinedFontPreview } from '../modules/main-view/use-combined-font-preview';
import Preview from '../modules/preview';
import { useWorkspace } from '../use-workspace';

const WorkSpaceView: FC = () => {
  const { font, error } = useCombinedFontPreview();
  const groups = useGlyphGroups();
  const [{ selectedAtlas }, dispatch] = useWorkspace();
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
              label={name}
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
        <MainView font={font} error={error} atlasIndex={Math.max(0, atlasIndex)} atlasName={activeAtlas} />
      </Box>
      <Preview font={font} error={error} />
    </>
  );
};

export default WorkSpaceView;
