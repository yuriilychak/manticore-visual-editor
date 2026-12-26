import { type FC } from 'react';

import { Box } from '@mui/material';

import { DIVIDER_SIZE, MIN_PANE_SIZE } from './constants';
import { DetailSection } from './detail-section';
import { ProjectSection } from './project-section';
import Separator from './separator';
import { useSectionResize } from './use-section-resize';

const WorkingScreen: FC = () => {
  const { containerRef, gridTemplateColumns, gridTemplateRows, panePercentages, startResize } = useSectionResize();

  return (
    <Box
      component="main"
      display="grid"
      flexGrow={1}
      gridTemplateColumns={gridTemplateColumns}
      minHeight={0}
      overflow="hidden"
      ref={containerRef}
    >
      <Box aria-label="Left panel" component="section" minHeight={0} minWidth={MIN_PANE_SIZE} overflow="hidden">
        <ProjectSection />
      </Box>
      <Separator
        ariaLabel="Resize left panel"
        direction="left"
        onResizeStart={startResize}
        panePercentages={panePercentages}
      />
      <Box
        display="grid"
        gridTemplateRows={gridTemplateRows}
        minHeight={MIN_PANE_SIZE * 2 + DIVIDER_SIZE}
        minWidth={MIN_PANE_SIZE}
        overflow="hidden"
      >
        <Box aria-label="Top editor section" component="section" minHeight={MIN_PANE_SIZE} />
        <Separator
          ariaLabel="Resize editor sections"
          direction="top"
          onResizeStart={startResize}
          panePercentages={panePercentages}
        />
        <Box aria-label="Bottom editor section" component="section" minHeight={MIN_PANE_SIZE} />
      </Box>
      <Separator
        ariaLabel="Resize right panel"
        direction="right"
        onResizeStart={startResize}
        panePercentages={panePercentages}
      />
      <Box aria-label="Right panel" component="section" minHeight={0} minWidth={MIN_PANE_SIZE} overflow="hidden">
        <DetailSection />
      </Box>
    </Box>
  );
};

export default WorkingScreen;
