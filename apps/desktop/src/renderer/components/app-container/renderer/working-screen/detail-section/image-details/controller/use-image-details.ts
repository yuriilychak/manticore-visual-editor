import type { ProjectImageInfo } from '@manticore/project';
import type { ProjectContent } from '@manticore/project/types';
import { ImagePolygonizer } from 'image-polygonizer';
import { type MouseEvent, useCallback, useEffect, useReducer, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useProjectPath } from '../../../../../project-structure-context';

import type { ControlProps, ControlValueById } from '../image-controls/types';

import {
  createImageUpdate,
  createTriangulatedPolygons,
  getPolygonCrop,
  getPolygonOffset,
  loadCroppedHasTransparency,
  removeMeshPoints,
  toEditorPoints,
  toStoredPoints
} from './helpers';
import { imageDetailsReducer, INITIAL_IMAGE_DETAILS_STATE } from './reducer';

const isStrictQuad = (points: Int16Array) => {
  if (points.length !== 8) return false;
  const vertices = Array.from({ length: 4 }, (_, index) => ({ x: points[index * 2], y: points[index * 2 + 1] }));
  const corners = new Set(vertices.map(({ x, y }) => `${x}:${y}`));
  const xs = [...new Set(vertices.map(({ x }) => x))];
  const ys = [...new Set(vertices.map(({ y }) => y))];
  return (
    corners.size === 4 &&
    xs.length === 2 &&
    ys.length === 2 &&
    vertices.every((vertex, index) => {
      const next = vertices[(index + 1) % vertices.length];
      return vertex.x === next.x || vertex.y === next.y;
    })
  );
};

const useImageDetails = ({ id }: ProjectContent) => {
  const { t } = useTranslation();
  const projectPath = useProjectPath();
  const [state, dispatch] = useReducer(imageDetailsReducer, INITIAL_IMAGE_DETAILS_STATE);
  const [pendingImageInfo, setPendingImageInfo] = useState<ProjectImageInfo | null>(null);
  const {
    alphaThreshold,
    applying,
    colorMargin,
    croppedHasTransparency,
    generatePolygons,
    maxPointCount,
    meshEditor,
    meshesEnabled,
    metadataResult,
    minimalDistance,
    polygonEditor,
    previewVersion,
    slice9,
    transparentPadding
  } = state;
  const metadata =
    metadataResult?.id === id && metadataResult.projectPath === projectPath ? metadataResult.value : null;
  const previewMetadata = metadata && pendingImageInfo ? { ...metadata, imageInfo: pendingImageInfo } : metadata;
  const canGeneratePolygons = Boolean(metadata?.supportsTransparency && croppedHasTransparency);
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
  const hasPolygonConfigurationChanges = Boolean(
    metadata &&
    (alphaThreshold !== metadata.polygonSettings.alphaThreshold ||
      colorMargin !== metadata.polygonSettings.colorMargin ||
      generatePolygons !== metadata.polygonSettings.polygonsApplied ||
      maxPointCount !== metadata.polygonSettings.maxPointCount ||
      meshesEnabled !== metadata.polygonSettings.meshesEnabled ||
      minimalDistance !== metadata.polygonSettings.minimalDistance ||
      JSON.stringify(slice9) !== JSON.stringify(metadata.polygonSettings.slice9) ||
      transparentPadding !== metadata.polygonSettings.transparentPadding)
  );
  const hasConfigurationChanges =
    hasPolygonConfigurationChanges ||
    Boolean(pendingImageInfo && JSON.stringify(pendingImageInfo) !== JSON.stringify(metadata?.imageInfo));
  const handleControlChange = useCallback<ControlProps['onChange']>(
    (id, value) => dispatch({ type: 'control-changed', payload: { id, value } }),
    []
  );
  const handleSpriteSizeChange = useCallback((imageInfo: ProjectImageInfo) => setPendingImageInfo(imageInfo), []);

  useEffect(() => {
    const request = { active: true };
    void window.manticore
      ?.loadImageMetadata?.(projectPath, id)
      .then(async (value) => {
        if (!request.active) return;
        dispatch({ type: 'metadata-loaded', payload: { id, projectPath, value } });
        const hasTransparency = value.supportsTransparency && (
          value.polygonSettings.cropHasTransparency ??
          await loadCroppedHasTransparency(projectPath, id, value.format, value.polygonSettings.crop, request)
        );
        if (request.active) dispatch({ type: 'cropped-transparency-loaded', payload: { hasTransparency } });
      })
      .catch(() => undefined);

    return () => {
      request.active = false;
    };
  }, [id, projectPath]);

  const applyPolygonSettings = useCallback(async () => {
    const apply = window.manticore?.applyImagePolygonSettings;
    const loadSource = window.manticore?.loadImageSource;
    const saveImageInfo = window.manticore?.saveImageInfo;
    if (
      !metadata ||
      (hasPolygonConfigurationChanges && (!apply || !loadSource)) ||
      (pendingImageInfo && !saveImageInfo)
    )
      return;

    dispatch({ type: 'applying-changed', payload: { applying: true } });
    try {
      let value = metadata;
      if (hasPolygonConfigurationChanges && metadata.polygonSettings.meshesEnabled && !meshesEnabled) {
        const polygons = await removeMeshPoints(metadata.polygonSettings);
        value = await apply!(projectPath, id, {
          ...metadata.polygonSettings,
          alphaThreshold,
          colorMargin,
          maxPointCount,
          meshesEnabled,
          minimalDistance,
          polygons,
          slice9,
          transparentPadding
        });
      } else if (hasPolygonConfigurationChanges) {
        const source = await loadSource!(projectPath, id);
        const settings = await createImageUpdate(source, {
          alphaThreshold,
          colorMargin,
          format: metadata.format,
          generatePolygons,
          maxPointCount,
          meshesEnabled,
          minimalDistance,
          slice9,
          transparentPadding
        });
        value = await apply!(projectPath, id, settings);
      }
      if (pendingImageInfo) {
        value = await saveImageInfo!(projectPath, id, pendingImageInfo);
        setPendingImageInfo(null);
      }
      dispatch({ type: 'metadata-updated', payload: { id, projectPath, value } });
    } finally {
      dispatch({ type: 'applying-changed', payload: { applying: false } });
    }
  }, [
    alphaThreshold,
    colorMargin,
    generatePolygons,
    id,
    maxPointCount,
    meshesEnabled,
    metadata,
    hasPolygonConfigurationChanges,
    minimalDistance,
    pendingImageInfo,
    projectPath,
    slice9,
    transparentPadding
  ]);
  const openPolygonEditor = useCallback(async () => {
    const source = await window.manticore?.loadImageSource?.(projectPath, id);
    if (!source || !metadata?.polygonSettings.polygons.length) return;
    dispatch({ type: 'polygon-editor-opened', payload: { source } });
  }, [id, metadata, projectPath]);
  const openMeshEditor = useCallback(async () => {
    const source = await window.manticore?.loadImageSource?.(projectPath, id);
    if (!source || !metadata?.polygonSettings.meshesEnabled || metadata.polygonSettings.slice9) return;
    dispatch({ type: 'mesh-editor-opened', payload: { source } });
  }, [id, metadata, projectPath]);
  const checkBounds = (polygons: Int16Array[]) => {
    if (!metadata) return false;
    const box = metadata.polygonSettings.alphaCrop ?? metadata.polygonSettings.crop;
    const bounds = getPolygonCrop(polygons);
    const x = box.x - bounds.x;
    const y = box.y - bounds.y;
    if (x >= -128 && x <= 127 && y >= -128 && y <= 127) return true;
    window.alert(t('details.boxOffsetWarning', { x, y }));
    return false;
  };
  const savePolygonEditor = async (selectedPolygonIndex: number, points: Int16Array) => {
    if (!metadata || !window.manticore?.applyImagePolygonSettings) return;
    dispatch({ type: 'applying-changed', payload: { applying: true } });
    const polygonizer = new ImagePolygonizer();
    try {
      await polygonizer.init();
      const editorPolygons = metadata.polygonSettings.polygons.map(({ points: original }, index) =>
        index === selectedPolygonIndex ? points : toEditorPoints(original, metadata.polygonSettings.offset)
      );
      if (!checkBounds(editorPolygons)) return;
      const offset = getPolygonOffset(editorPolygons);
      const updatedPolygons = await createTriangulatedPolygons(
        polygonizer,
        editorPolygons.map((polygon) => toStoredPoints(polygon, offset))
      );
      const value = await window.manticore.applyImagePolygonSettings(projectPath, id, {
        ...metadata.polygonSettings,
        crop: getPolygonCrop(editorPolygons),
        cropHasTransparency: undefined,
        offset,
        polygons: updatedPolygons,
        polygonsApplied: true
      });
      dispatch({ type: 'metadata-updated', payload: { id, projectPath, value } });
      dispatch({ type: 'polygon-editor-closed' });
    } finally {
      polygonizer.cancel();
      dispatch({ type: 'applying-changed', payload: { applying: false } });
    }
  };
  const deletePolygonEditor = async (selectedPolygonIndex: number) => {
    if (!metadata || !window.manticore?.applyImagePolygonSettings || metadata.polygonSettings.polygons.length <= 1)
      return;
    dispatch({ type: 'applying-changed', payload: { applying: true } });
    try {
      const polygons = metadata.polygonSettings.polygons.filter((_, index) => index !== selectedPolygonIndex);
      if (!checkBounds(polygons.map(({ points }) => toEditorPoints(points, metadata.polygonSettings.offset)))) return false;
      const value = await window.manticore.applyImagePolygonSettings(projectPath, id, {
        ...metadata.polygonSettings,
        polygons,
        polygonsApplied: true
      });
      dispatch({ type: 'metadata-updated', payload: { id, projectPath, value } });
    } finally {
      dispatch({ type: 'applying-changed', payload: { applying: false } });
    }
  };
  const saveMeshEditor = async (
    selectedPolygonIndex: number,
    points: Int16Array,
    meshPoints: Int16Array,
    meshTriangles: Uint8Array
  ) => {
    if (!metadata || !window.manticore?.applyImagePolygonSettings) return;
    dispatch({ type: 'applying-changed', payload: { applying: true } });
    try {
      const editorPolygons = metadata.polygonSettings.polygons.map(({ points: original }) =>
        toEditorPoints(original, metadata.polygonSettings.offset)
      );
      const editorMeshPoints = metadata.polygonSettings.polygons.map(({ meshPoints: original }) =>
        toEditorPoints(original, metadata.polygonSettings.offset)
      );
      editorPolygons[selectedPolygonIndex] = new Int16Array(points);
      editorMeshPoints[selectedPolygonIndex] = new Int16Array(meshPoints);
      if (!checkBounds(editorPolygons)) return;
      const offset = getPolygonOffset([...editorPolygons, ...editorMeshPoints]);
      const crop = getPolygonCrop(editorPolygons);
      const isQuad = !metadata.polygonSettings.polygonsApplied && isStrictQuad(editorPolygons[0]);
      if (isQuad) {
        crop.width -= 1;
        crop.height -= 1;
      }
      const polygons = metadata.polygonSettings.polygons.map((polygon, index) => ({
        meshPoints: toStoredPoints(editorMeshPoints[index], offset),
        meshTriangles: index === selectedPolygonIndex ? meshTriangles : polygon.meshTriangles,
        points: toStoredPoints(editorPolygons[index], offset),
        triangles: polygon.triangles
      }));
      const value = await window.manticore.applyImagePolygonSettings(projectPath, id, {
        ...metadata.polygonSettings,
        crop,
        offset,
        polygons,
        polygonsApplied: !isQuad
      });
      dispatch({ type: 'metadata-updated', payload: { id, projectPath, value } });
      dispatch({ type: 'mesh-editor-closed' });
    } finally {
      dispatch({ type: 'applying-changed', payload: { applying: false } });
    }
  };
  const closePolygonEditor = useCallback(() => dispatch({ type: 'polygon-editor-closed' }), []);
  const closeMeshEditor = useCallback(() => dispatch({ type: 'mesh-editor-closed' }), []);
  const polygonEditorDialog =
    polygonEditor && metadata
      ? {
          format: metadata.format,
          image: polygonEditor.source,
          maxPointCount: metadata.polygonSettings.maxPointCount,
          onClose: closePolygonEditor,
          onDelete: deletePolygonEditor,
          onSubmit: savePolygonEditor,
          open: true,
          polygons: metadata.polygonSettings.polygons.map(({ points }) =>
            toEditorPoints(points, metadata.polygonSettings.offset)
          )
        }
      : null;
  const meshEditorDialog =
    meshEditor && metadata
      ? {
          format: metadata.format,
          image: meshEditor.source,
          maxPointCount: metadata.polygonSettings.maxPointCount,
          meshes: metadata.polygonSettings.polygons.map(({ meshPoints, meshTriangles, points, triangles }) => ({
            meshPoints: toEditorPoints(meshPoints, metadata.polygonSettings.offset),
            meshTriangles,
            points: toEditorPoints(points, metadata.polygonSettings.offset),
            triangles
          })),
          onClose: closeMeshEditor,
          onSubmit: saveMeshEditor,
          open: true
        }
      : null;
  const handleButtonClick = useCallback(
    ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
      switch (currentTarget.id) {
        case 'apply':
          void applyPolygonSettings();
          break;
        case 'modify':
          void openPolygonEditor();
          break;
        case 'modifyMeshes':
          void openMeshEditor();
          break;
      }
    },
    [applyPolygonSettings, openMeshEditor, openPolygonEditor]
  );

  return {
    applying,
    canApplyPolygonSettings: Boolean(
      hasConfigurationChanges &&
      !applying &&
      (!hasPolygonConfigurationChanges ||
        (window.manticore?.applyImagePolygonSettings && window.manticore?.loadImageSource)) &&
      (!pendingImageInfo || window.manticore?.saveImageInfo)
    ),
    canGeneratePolygons,
    canModifyPolygons: Boolean(
      generatePolygons && !metadata?.polygonSettings.meshesEnabled && metadata?.polygonSettings.polygons.length
    ),
    canModifyMeshes: Boolean(metadata?.polygonSettings.meshesEnabled && !metadata.polygonSettings.slice9),
    controlValues,
    generatePolygons,
    handleButtonClick,
    handleControlChange,
    handleSpriteSizeChange,
    metadata: previewMetadata,
    meshEditorDialog,
    polygonEditorDialog,
    previewVersion,
    slice9
  };
};

export default useImageDetails;
