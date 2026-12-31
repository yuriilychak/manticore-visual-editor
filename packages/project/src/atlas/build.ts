import { AssetType } from '../asset-type';
import type { ProjectImageCrop, ProjectImagePolygonSettings } from '../image-polygon-settings';
import type { ProjectContent, ProjectSpritesheets, ProjectTextureAtlasQuadItem } from '../types';
import type { AtlasCharacter } from './animations';
import { check, integer } from './binary';
import type { AtlasPiece, RuntimeSprite } from './metadata';

function rotation(item: ProjectTextureAtlasQuadItem) {
  return item.rotation ?? (item.rotated ? 90 : 0);
}

export function buildSprite(
  id: number,
  name: string | undefined,
  settings: ProjectImagePolygonSettings,
  box: ProjectImageCrop,
  items: ProjectTextureAtlasQuadItem[]
): RuntimeSprite {
  const { crop, offset, polygons, slice9, meshesEnabled } = settings;
  const polygonal = settings.polygonsApplied && !slice9;
  const border = settings.transparentPadding && !polygonal;
  const pad = border ? 1 : 0;
  const base = { id, name, width: box.width, height: box.height };
  check(items.length === (polygonal ? polygons.length : 1), `Image ${id} has an invalid piece count`);
  const first = items[0];
  if (!polygonal && !(meshesEnabled && polygons[0]?.meshPoints.length)) {
    check(first.polygonIndex === undefined);
    return { ...base, kind: 'quad', border, slice9, x: first.x - pad, y: first.y - pad, rotation: rotation(first) };
  }

  const byIndex = new Map(items.map((item) => [item.polygonIndex ?? 0, item]));
  const pieces: AtlasPiece[] = polygons.map((polygon, index) => {
    const placement = byIndex.get(index);
    check(placement, `Image ${id} has a missing polygon`);
    const mesh = meshesEnabled && !!polygon.meshPoints.length;
    const xs = polygon.points.filter((_, i) => !(i % 2)),
      ys = polygon.points.filter((_, i) => i % 2);
    const left = Math.min(...xs),
      top = Math.min(...ys),
      right = Math.max(...xs),
      bottom = Math.max(...ys);
    const x = left - offset,
      y = top - offset;
    if (placement.polygonIndex === undefined) {
      check(
        x === crop.x && y === crop.y && right - left === crop.width && bottom - top === crop.height,
        `Image ${id} has inconsistent quad bounds`
      );
    } else check(x - crop.x === placement.localX && y - crop.y === placement.localY, `Image ${id} placement changed`);
    const points = [...polygon.points, ...(mesh ? polygon.meshPoints : [])].map((value, i) => {
      const min = i % 2 ? top : left,
        max = i % 2 ? bottom : right;
      check(value >= min && value <= max, `Image ${id} has a vertex outside the boundary`);
      if (!border) return value - min;
      return value - min + (value === min ? 0 : value === max ? 2 : 1);
    });
    return {
      x: placement.x - pad,
      y: placement.y - pad,
      rotation: rotation(placement),
      mesh,
      points,
      offsetX: x - pad,
      offsetY: y - pad,
      indices: Array.from(mesh ? polygon.meshTriangles : polygon.triangles)
    };
  });
  const gx = pieces.reduce((m, p) => Math.min(m, p.offsetX), Infinity);
  const gy = pieces.reduce((m, p) => Math.min(m, p.offsetY), Infinity);
  for (const p of pieces) {
    p.offsetX -= gx;
    p.offsetY -= gy;
  }
  const boxX = box.x - gx,
    boxY = box.y - gy;
  check(
    boxX >= -128 && boxX <= 127 && boxY >= -128 && boxY <= 127,
    `Image ${id} bounding box offset (${boxX}, ${boxY}) must be within -128..127`
  );
  return { ...base, kind: 'pieces', pieces, boxX, boxY };
}

export function atlasOwners(content: ProjectContent[]) {
  const byId = new Map(content.map((item) => [item.id, item]));
  const owners = new Map<number, number>();
  for (const image of content) {
    if (image.type !== AssetType.Image) continue;
    let parent = byId.get(image.parentId);
    for (let depth = 0; parent; depth++) {
      check(depth < content.length, 'Invalid atlas ancestry');
      if (parent.type === AssetType.TextureAtlas) {
        owners.set(image.id, parent.id);
        break;
      }
      parent = byId.get(parent.parentId);
    }
  }
  return owners;
}

export function buildCharacters(
  atlas: ProjectContent,
  owners: Map<number, number>,
  sheets: ProjectSpritesheets,
  boxes: Map<number, ProjectImageCrop>
) {
  const characters: AtlasCharacter[] = [];
  const records = new Map<number, { key: number }>();
  function register(id: number, record: { key: number }) {
    check(Number.isSafeInteger(id) && !records.has(id), 'Duplicate or invalid spritesheet editor ID');
    records.set(id, record);
    check(records.size <= 255, `Atlas ${atlas.name} exceeds 255 combined character, skin and animation keys`);
  }
  for (const [name, c] of Object.entries(sheets.characters)) {
    const character: AtlasCharacter = { name, key: 0, width: c.width, height: c.height, skins: [] };
    let owner: number | undefined;
    for (const [skinName, s] of Object.entries(c.skins)) {
      const clips: AtlasCharacter['skins'][number]['clips'] = [];
      for (const [clipName, a] of Object.entries(s.animations)) {
        if (!a.frames.length) continue;
        const label = [name, skinName, clipName].join('/');
        for (const f of a.frames) {
          const current = owners.get(f.spriteId);
          check(current !== undefined, `${label} frame ${f.id} references missing or unassigned image ${f.spriteId}`);
          check(
            owner === undefined || owner === current,
            `${label} frame ${f.id} spans atlases ${owner} and ${current}`
          );
          owner = current;
        }
        if (owner !== atlas.id) continue;
        check(Number.isInteger(a.fps) && a.fps >= 1 && a.fps <= 256, `${label} FPS must be 1–256`);
        check(a.frames.length <= 65535, `${label} exceeds 65535 frames`);
        const clip = {
          key: 0,
          name: clipName,
          fps: a.fps,
          frames: a.frames.map((f) => {
            const box = boxes.get(f.spriteId);
            check(box, `Missing frame sprite ${f.spriteId}`);
            const bake = (a: number, b: number, c: number) => integer(a, 32767, -32768) + integer(b, 32767, -32768) + c;
            return { spriteId: f.spriteId, x: bake(a.offsetX, f.offsetX, box.x), y: bake(a.offsetY, f.offsetY, box.y) };
          })
        };
        register(a.id, clip);
        clips.push(clip);
      }
      if (clips.length) {
        const skin = { key: 0, name: skinName, clips };
        register(s.id, skin);
        character.skins.push(skin);
      }
    }
    if (character.skins.length) {
      register(c.id, character);
      characters.push(character);
    }
  }

  // Reserve surviving keys before assigning any new ones, even when IDs sort earlier.
  const keys: Record<string, number> = {};
  const used = new Set<number>();
  for (const [id, record] of records) {
    const key = atlas.spritesheetKeys?.[id];
    if (key === undefined) continue;
    check(!used.has(key), 'Duplicate spritesheet runtime key');
    used.add(integer(key, 255, 1));
    record.key = keys[id] = key;
  }
  let next = 1;
  for (const [id, record] of [...records].sort(([a], [b]) => a - b)) {
    if (record.key) continue;
    while (used.has(next)) next++;
    record.key = keys[id] = next++;
  }
  return { characters, keys };
}
