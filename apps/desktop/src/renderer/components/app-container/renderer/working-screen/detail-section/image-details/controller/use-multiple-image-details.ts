import type { ProjectImageInfo, ProjectImageMetadata } from '@manticore/project';
import { useCallback, useEffect, useReducer, useState } from 'react';

import { mapImages } from '../../../../../map-images';
import { useProjectPath } from '../../../../../project-structure-context';

import type { ControlProps, ControlValueById } from '../image-controls/types';

import { createImageUpdate, loadCroppedHasTransparency, removeMeshPoints } from './helpers';
import { imageDetailsReducer, INITIAL_IMAGE_DETAILS_STATE } from './reducer';

const useMultipleImageDetails = (imageIds: readonly number[]) => {
  const projectPath = useProjectPath();
  const [state, dispatch] = useReducer(imageDetailsReducer, INITIAL_IMAGE_DETAILS_STATE);
  const [canGeneratePolygons, setCanGeneratePolygons] = useState(false);
  const [hasPolygonConfigurationChanges, setHasPolygonConfigurationChanges] = useState(false);
  const [pendingImageInfo, setPendingImageInfo] = useState<ProjectImageInfo | null>(null);
  const [previewMetadata, setPreviewMetadata] = useState<ProjectImageMetadata | null>(null);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [processedImageCount, setProcessedImageCount] = useState(0);
  const [sourceSize, setSourceSize] = useState({ height: 1, width: 1 });
  const previewImageId = imageIds.at(-1) ?? 0;
  const displayedPreviewMetadata =
    previewMetadata && pendingImageInfo ? { ...previewMetadata, imageInfo: pendingImageInfo } : previewMetadata;
  const hasConfigurationChanges = hasPolygonConfigurationChanges || Boolean(pendingImageInfo);
  const {
    alphaThreshold,
    applying,
    colorMargin,
    generatePolygons,
    maxPointCount,
    meshesEnabled,
    minimalDistance,
    slice9,
    transparentPadding
  } = state;
  const controlValues: ControlValueById = {
    alphaThreshold,
    colorMargin,
    enableMeshes: meshesEnabled,
    pointCount: maxPointCount,
    minimalDistance,
    slice9: Boolean(slice9),
    sliceHorizontal: [slice9?.left ?? 0, slice9?.right ?? 0],
    sliceVertical: [slice9?.top ?? 0, slice9?.bottom ?? 0],
    transparentPadding,
    usePolygonsInsteadOfQuads: generatePolygons
  };
  const handleControlChange = useCallback<ControlProps['onChange']>((id, value) => {
    dispatch({ type: 'control-changed', payload: { id, value } });
    setHasPolygonConfigurationChanges(true);
  }, []);
  const handleSpriteSizeChange = useCallback((imageInfo: ProjectImageInfo) => setPendingImageInfo(imageInfo), []);

  useEffect(() => {
    const request = { active: true };
    void mapImages(imageIds, async (id) => {
      if (!request.active) return null;
      const metadata = await window.manticore?.loadImageMetadata?.(projectPath, id);
      if (!metadata || !request.active) return null;
      const hasTransparency =
        metadata.supportsTransparency &&
        (metadata.polygonSettings.cropHasTransparency ??
          (await loadCroppedHasTransparency(projectPath, id, metadata.format, metadata.polygonSettings.crop, request)));
      return {
        canGeneratePolygons: hasTransparency,
        height: metadata.croppedHeight,
        metadata,
        width: metadata.croppedWidth
      };
    })
      .then((values) => {
        if (!request.active || values.some((value) => !value)) return;
        const metadata = values.filter((value): value is NonNullable<typeof value> => Boolean(value));
        setCanGeneratePolygons(metadata.every(({ canGeneratePolygons }) => canGeneratePolygons));
        setPreviewMetadata(metadata.at(-1)?.metadata ?? null);
        setSourceSize({
          height: Math.min(...metadata.map(({ height }) => height)),
          width: Math.min(...metadata.map(({ width }) => width))
        });
      })
      .catch(() => undefined);

    return () => {
      request.active = false;
    };
  }, [imageIds, projectPath]);

  const applyPolygonSettings = useCallback(async () => {
    const apply = window.manticore?.applyImagePolygonSettings;
    const loadSource = window.manticore?.loadImageSource;
    const loadMetadata = window.manticore?.loadImageMetadata;
    const saveImageInfo = window.manticore?.saveImageInfo;
    if (
      !loadMetadata ||
      !hasConfigurationChanges ||
      (hasPolygonConfigurationChanges && (!apply || !loadSource)) ||
      (pendingImageInfo && !saveImageInfo)
    )
      return;

    dispatch({ type: 'applying-changed', payload: { applying: true } });
    setProcessedImageCount(0);
    try {
      const results = await mapImages(
        imageIds,
        async (id) => {
          try {
            const metadata = await loadMetadata(projectPath, id);
            let updatedMetadata = metadata;
            const settings =
              hasPolygonConfigurationChanges && metadata.polygonSettings.meshesEnabled && !meshesEnabled
                ? {
                    ...metadata.polygonSettings,
                    alphaThreshold,
                    colorMargin,
                    maxPointCount,
                    meshesEnabled,
                    minimalDistance,
                    polygons: await removeMeshPoints(metadata.polygonSettings),
                    slice9,
                    transparentPadding
                  }
                : hasPolygonConfigurationChanges
                  ? await createImageUpdate(await loadSource!(projectPath, id), {
                      alphaThreshold,
                      colorMargin,
                      format: metadata.format,
                      generatePolygons,
                      maxPointCount,
                      meshesEnabled,
                      minimalDistance,
                      slice9,
                      transparentPadding
                    })
                  : null;
            if (settings) updatedMetadata = await apply!(projectPath, id, settings);
            if (pendingImageInfo) updatedMetadata = await saveImageInfo!(projectPath, id, pendingImageInfo);
            if (id === previewImageId) setPreviewMetadata(updatedMetadata);
            return { status: 'fulfilled' as const };
          } catch (reason) {
            return { status: 'rejected' as const, reason };
          } finally {
            setProcessedImageCount((count) => count + 1);
          }
        },
        2
      );
      const failedResult = results.find((result) => result.status === 'rejected');
      if (failedResult?.status === 'rejected') throw failedResult.reason;
      setHasPolygonConfigurationChanges(false);
      setPendingImageInfo(null);
      setPreviewVersion((version) => version + 1);
    } finally {
      dispatch({ type: 'applying-changed', payload: { applying: false } });
    }
  }, [
    alphaThreshold,
    colorMargin,
    generatePolygons,
    hasConfigurationChanges,
    hasPolygonConfigurationChanges,
    imageIds,
    maxPointCount,
    meshesEnabled,
    minimalDistance,
    pendingImageInfo,
    previewImageId,
    projectPath,
    slice9,
    transparentPadding
  ]);

  return {
    applying,
    canApplyPolygonSettings: Boolean(
      window.manticore?.loadImageMetadata &&
      hasConfigurationChanges &&
      (!hasPolygonConfigurationChanges ||
        (window.manticore?.applyImagePolygonSettings && window.manticore?.loadImageSource)) &&
      (!pendingImageInfo || window.manticore?.saveImageInfo) &&
      !applying
    ),
    canGeneratePolygons,
    controlValues,
    handleControlChange,
    handleSpriteSizeChange,
    applyPolygonSettings,
    generatePolygons,
    previewImageId,
    previewMetadata: displayedPreviewMetadata,
    previewVersion,
    processedImageCount,
    sourceHeight: sourceSize.height,
    sourceWidth: sourceSize.width
  };
};

export default useMultipleImageDetails;
