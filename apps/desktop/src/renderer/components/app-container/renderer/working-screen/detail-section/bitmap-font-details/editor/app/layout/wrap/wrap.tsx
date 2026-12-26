import { FunctionComponent } from 'react';

import Box from '@mui/material/Box';

import LeftBar from '../left-bar';
import RightBar from '../right-bar';
import WorkSpace from '../work-space';

import LoadingLayout from './loading-layout';

type WrapProps = {
  isLoading?: boolean;
  loadingLabel?: string;
  renderEditor?: boolean;
};

const Wrap: FunctionComponent<WrapProps> = ({ isLoading = false, loadingLabel, renderEditor = true }) => {
  return (
    <Box sx={{ height: '100%', position: 'relative', width: '100%' }}>
      {renderEditor && (
        <Box
          sx={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            visibility: isLoading ? 'hidden' : 'visible'
          }}
        >
          <Box
            sx={{
              display: 'flex',
              flex: 1,
              position: 'relative',
              height: 0,
              overflow: 'hidden',
              gap: '4px',
              p: '4px'
            }}
          >
            <LeftBar />
            <WorkSpace />
            <RightBar />
          </Box>
        </Box>
      )}
      {isLoading && (
        <Box sx={{ inset: 0, position: 'absolute' }}>
          <LoadingLayout label={loadingLabel} />
        </Box>
      )}
    </Box>
  );
};

export default Wrap;
