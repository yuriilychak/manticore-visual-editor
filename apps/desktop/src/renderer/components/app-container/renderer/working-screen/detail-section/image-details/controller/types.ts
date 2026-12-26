import type { ProjectImageMetadata } from '@manticore/project';
import type { ProjectImageSlice9 } from '@manticore/project/image-polygon-settings';

import type { ControlId, ControlValue } from '../image-controls/types';

export type Slice9 = { bottom: number; left: number; right: number; top: number };

export type ImageTransformOptions = {
  alphaThreshold: number;
  colorMargin: boolean;
  format: string;
  generatePolygons: boolean;
  maxPointCount: number;
  meshesEnabled: boolean;
  minimalDistance: number;
  slice9?: ProjectImageSlice9;
  transparentPadding: boolean;
};

export type PolygonEditorState = { source: ArrayBuffer };
export type MeshEditorState = { source: ArrayBuffer };

export type MetadataResult = { id: number; projectPath: string; value: ProjectImageMetadata };

export type ImageDetailsState = {
  alphaThreshold: number;
  applying: boolean;
  colorMargin: boolean;
  croppedHasTransparency: boolean;
  generatePolygons: boolean;
  meshesEnabled: boolean;
  maxPointCount: number;
  meshEditor: MeshEditorState | null;
  metadataResult: MetadataResult | null;
  minimalDistance: number;
  polygonEditor: PolygonEditorState | null;
  previewVersion: number;
  slice9?: Slice9;
  transparentPadding: boolean;
};

export type ImageDetailsAction =
  | { type: 'applying-changed'; payload: { applying: boolean } }
  | { type: 'control-changed'; payload: { id: ControlId; value: ControlValue } }
  | { type: 'cropped-transparency-loaded'; payload: { hasTransparency: boolean } }
  | { type: 'metadata-loaded'; payload: MetadataResult }
  | { type: 'metadata-updated'; payload: MetadataResult }
  | { type: 'mesh-editor-closed' }
  | { type: 'mesh-editor-opened'; payload: MeshEditorState }
  | { type: 'polygon-editor-closed' }
  | { type: 'polygon-editor-opened'; payload: PolygonEditorState };
