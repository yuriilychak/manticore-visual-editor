import type { Theme } from '@mui/material';

import { CHECKER_SIZE, EDITABLE_POLYGON_COLOR, POINT_SIZE, REFERENCE_POLYGON_COLOR } from '../polygon-editor-dialog/constants';
import type { Point } from '../polygon-editor-dialog/polygon-editor-builder';

type Mesh = { meshPoints: Int16Array; meshTriangles: Uint8Array; points: Int16Array; triangles: Uint8Array };

type MeshEditorBuilderProps = {
  bitmap: ImageBitmap;
  boundary: readonly Point[];
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  innerPoints: readonly Point[];
  meshes: readonly Mesh[];
  selectedPolygonIndex: number;
  theme: Theme;
  triangles: Uint8Array;
  zoom: number;
};

class MeshEditorBuilder {
  constructor(private readonly props: MeshEditorBuilderProps) {}

  draw() {
    const { bitmap, canvas, context, theme, zoom } = this.props;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = theme.palette.background.default;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = theme.palette.background.paper;
    for (let row = 0; row < canvas.height; row += CHECKER_SIZE) {
      for (let column = (row / CHECKER_SIZE % 2) * CHECKER_SIZE; column < canvas.width; column += CHECKER_SIZE * 2) context.fillRect(column, row, CHECKER_SIZE, CHECKER_SIZE);
    }
    const scale = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height) * zoom;
    const x = (canvas.width - bitmap.width * scale) / 2;
    const y = (canvas.height - bitmap.height * scale) / 2;
    context.drawImage(bitmap, x, y, bitmap.width * scale, bitmap.height * scale);
    this.props.meshes.forEach((mesh, index) => {
      if (index === this.props.selectedPolygonIndex) return;
      this.drawTriangles(Array.from({ length: mesh.points.length / 2 + mesh.meshPoints.length / 2 }, (_, pointIndex) => {
        const values = pointIndex < mesh.points.length / 2 ? mesh.points : mesh.meshPoints;
        const valueIndex = pointIndex < mesh.points.length / 2 ? pointIndex : pointIndex - mesh.points.length / 2;
        return { x: values[valueIndex * 2], y: values[valueIndex * 2 + 1] };
      }), mesh.meshTriangles, scale, x, y, REFERENCE_POLYGON_COLOR);
    });
    const points = [...this.props.boundary, ...this.props.innerPoints];
    this.drawTriangles(points, this.props.triangles, scale, x, y, EDITABLE_POLYGON_COLOR);
    context.fillStyle = EDITABLE_POLYGON_COLOR;
    points.forEach((point) => context.fillRect(x + point.x * scale - POINT_SIZE / 2, y + point.y * scale - POINT_SIZE / 2, POINT_SIZE, POINT_SIZE));
  }

  private drawTriangles(points: readonly Point[], triangles: Uint8Array, scale: number, x: number, y: number, color: string) {
    const { context } = this.props;
    for (let offset = 0; offset < triangles.length; offset += 3) {
      const indices = [triangles[offset], triangles[offset + 1], triangles[offset + 2]];
      if (indices.some((index) => index >= points.length)) continue;
      context.beginPath();
      context.moveTo(x + points[indices[0]].x * scale, y + points[indices[0]].y * scale);
      indices.slice(1).forEach((index) => context.lineTo(x + points[index].x * scale, y + points[index].y * scale));
      context.closePath();
      context.fillStyle = color;
      context.globalAlpha = 0.25;
      context.fill();
      context.globalAlpha = 1;
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.stroke();
    }
  }
}

export default MeshEditorBuilder;
