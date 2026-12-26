import { type FC } from 'react';

import { Box } from '@mui/material';

import useMultipleImageDetails from './controller/use-multiple-image-details';
import ImageActions from './image-actions';
import { ImageControls } from './image-controls';
import { ImagePreview } from './image-preview';
import MultipleImageProgressDialog from './multiple-image-progress-dialog';

type MultipleImageDetailsProps = {
  imageIds: readonly number[];
};

const MultipleImageDetails: FC<MultipleImageDetailsProps> = ({ imageIds }) => {
  const {
    applying,
    applyPolygonSettings,
    canApplyPolygonSettings,
    canGeneratePolygons,
    controlValues,
    generatePolygons,
    handleControlChange,
    handleSpriteSizeChange,
    previewImageId,
    previewMetadata,
    previewVersion,
    processedImageCount,
    sourceHeight,
    sourceWidth
  } = useMultipleImageDetails(imageIds);

  return (
    <Box display="flex" flexDirection="column" gap={2} mt={2}>
      <ImagePreview
        disabled={applying}
        id={previewImageId}
        metadata={previewMetadata}
        multiple
        onSpriteSizeChange={handleSpriteSizeChange}
        refreshVersion={previewVersion}
      />
      <ImageControls
        canGeneratePolygons={canGeneratePolygons}
        disabled={applying}
        generatePolygons={generatePolygons}
        onChange={handleControlChange}
        sourceHeight={sourceHeight}
        sourceWidth={sourceWidth}
        values={controlValues}
      />
      <ImageActions
        applying={applying}
        canApplyPolygonSettings={canApplyPolygonSettings}
        canModifyMeshes={false}
        canModifyPolygons={false}
        onClick={applyPolygonSettings}
      />
      <MultipleImageProgressDialog
        open={applying}
        processedImageCount={processedImageCount}
        totalImageCount={imageIds.length}
      />
    </Box>
  );
};

export default MultipleImageDetails;
