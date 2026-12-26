import type { ProjectContent } from '@manticore/project/types';
import { type FC } from 'react';

import { Box } from '@mui/material';

import { useImageDetails } from './controller';
import ImageActions from './image-actions';
import { ImageControls } from './image-controls';
import { ImageMetadata } from './image-metadata';
import { ImagePreview } from './image-preview';
import { MeshEditorDialog } from './mesh-editor-dialog';
import { PolygonEditorDialog } from './polygon-editor-dialog';

type ImageDetailsProps = {
  item: ProjectContent;
};

const ImageDetails: FC<ImageDetailsProps> = ({ item }) => {
  const { id } = item;
  const {
    applying,
    canApplyPolygonSettings,
    canGeneratePolygons,
    canModifyMeshes,
    canModifyPolygons,
    controlValues,
    generatePolygons,
    handleButtonClick,
    handleControlChange,
    handleSpriteSizeChange,
    metadata,
    meshEditorDialog,
    polygonEditorDialog,
    previewVersion,
    slice9
  } = useImageDetails(item);

  return (
    <Box display="flex" flexDirection="column" gap={2} mt={2}>
      <ImagePreview
        disabled={applying}
        id={id}
        metadata={metadata}
        onSpriteSizeChange={handleSpriteSizeChange}
        refreshVersion={previewVersion}
        slice9={slice9}
      />
      {metadata && <ImageMetadata metadata={metadata} />}
      <ImageControls
        canGeneratePolygons={canGeneratePolygons}
        disabled={applying}
        generatePolygons={generatePolygons}
        onChange={handleControlChange}
        sourceHeight={metadata?.croppedHeight ?? 1}
        sourceWidth={metadata?.croppedWidth ?? 1}
        values={controlValues}
      />
      <ImageActions
        applying={applying}
        canApplyPolygonSettings={canApplyPolygonSettings}
        canModifyMeshes={canModifyMeshes}
        canModifyPolygons={canModifyPolygons}
        onClick={handleButtonClick}
      />
      {polygonEditorDialog && <PolygonEditorDialog {...polygonEditorDialog} />}
      {meshEditorDialog && <MeshEditorDialog {...meshEditorDialog} />}
    </Box>
  );
};

export default ImageDetails;
