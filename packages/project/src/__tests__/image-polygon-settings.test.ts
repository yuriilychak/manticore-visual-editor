import { describe, expect, test } from '@jest/globals';

import { createQuadPolygonSettings, deserializeProjectImagePolygonSettings, serializeProjectImagePolygonSettings } from '../image-polygon-settings';

describe('image polygon settings', () => {
  test('stores triangle indices as byte triples', () => {
    const settings = createQuadPolygonSettings({ alphaThreshold: 254, maxPointCount: 32, minimalDistance: 256, polygonsApplied: true }, { format: 'png', height: 4, width: 3 });

    const serialized = serializeProjectImagePolygonSettings(settings);

    expect(new TextDecoder().decode(serialized)).toContain('"triangles":[0,1,2,0,2,3]');
    expect(deserializeProjectImagePolygonSettings(serialized)).toEqual(settings);
  });

  test('supports the lower bounds', () => {
    const settings = createQuadPolygonSettings({ alphaThreshold: 0, maxPointCount: 5, minimalDistance: 1, polygonsApplied: false }, { format: 'png', height: 1, width: 1 });

    expect(deserializeProjectImagePolygonSettings(serializeProjectImagePolygonSettings(settings))).toEqual(settings);
  });

  test('stores triangle indices as bytes for polygons up to 256 points', () => {
    const points = new Uint16Array(33 * 2);
    const triangles = new Uint8Array([0, 1, 32]);
    const settings = createQuadPolygonSettings({ alphaThreshold: 0, maxPointCount: 256, minimalDistance: 1, polygonsApplied: true }, { format: 'png', height: 1, width: 1 });
    settings.polygons = [{ meshPoints: new Uint16Array(0), meshTriangles: new Uint8Array(0), points, triangles }];

    expect(deserializeProjectImagePolygonSettings(serializeProjectImagePolygonSettings(settings))).toEqual(settings);
  });

  test('migrates packed triangle indices from existing settings', () => {
    const settings = createQuadPolygonSettings({ alphaThreshold: 0, maxPointCount: 32, minimalDistance: 1, polygonsApplied: false }, { format: 'png', height: 1, width: 1 });
    const legacy = JSON.parse(new TextDecoder().decode(serializeProjectImagePolygonSettings(settings))) as { polygons: { triangles: number[] }[] };
    legacy.polygons[0].triangles = [34, 67];

    expect(deserializeProjectImagePolygonSettings(new TextEncoder().encode(JSON.stringify(legacy))).polygons[0].triangles).toEqual(new Uint8Array([0, 1, 2, 0, 2, 3]));
  });
});
