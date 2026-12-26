import { type FC, useReducer } from 'react';
import { useGlyphGroups } from 'src/store/legend';
import { getAtlasNames } from 'src/store/legend/glyph-groups';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import MainView from './modules/main-view';
import { useCombinedFontPreview } from './modules/main-view/use-combined-font-preview';
import Preview from './modules/preview';
import { INITIAL_WORKSPACE, workspaceReducer } from './reducer';
import { WorkspaceContext } from './use-workspace';

const WorkSpace: FC = () => {
  const { font, error } = useCombinedFontPreview();
  const groups = useGlyphGroups();
  const workspace = useReducer(workspaceReducer, INITIAL_WORKSPACE);
  const [{ selectedAtlas }, dispatch] = workspace;
  const selectAtlas = (_: unknown, name: string) => dispatch({ type: 'select-atlas', name });
  const atlasNames = getAtlasNames(groups);
  const activeAtlas = atlasNames.includes(selectedAtlas) ? selectedAtlas : 'Latin';
  const atlasIndex = font?.atlasNames.indexOf(activeAtlas) ?? 0;

  return (
    <WorkspaceContext.Provider value={workspace}>
      <Box
        sx={{
          position: 'relative',
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          width: 0,
          gap: '4px'
        }}
      >
        <Box sx={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
          <Tabs
            value={activeAtlas}
            onChange={selectAtlas}
            variant="scrollable"
            sx={{ minHeight: 34, bgcolor: 'background.sidebar' }}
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
      </Box>
    </WorkspaceContext.Provider>
  );
};

export default WorkSpace;
