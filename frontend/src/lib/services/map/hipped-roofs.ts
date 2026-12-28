import {
  ModuleLayer, RoofsModule, localPosition, originAt, type LngLat, type RoofsLayerOptions
} from 'maplibre-landmarks';
import { SkeletonBuilder } from 'straight-skeleton';
import { ShapeUtils, Vector2, Vector3 } from 'three';

type Footprint = { centroid: LngLat; polygons: LngLat[][][] };
type Roof = {
  shape: string;
  roofHeight?: number;
  roofAngle?: number;
  direction?: number;
  orientation?: string;
};
type Mesh = { positions: number[]; normals: number[]; colors: number[] };
type Built = { roofHeight: number; mesh: Mesh };
type Build = (footprint: Footprint, props: Roof, attached?: LngLat[]) => Built | null;

// Keep the cost of the straight skeleton bounded on the map's render thread.
const MAX_VERTICES = 64;

function followEaves(f: Footprint, props: Roof, original: Built): Built | null {
  const { normals, colors } = original.mesh;
  // The bounding-box hip needs vertical infill where a wall is set back.
  // Keep the original mesh for ordinary hips and explicitly aligned ridges.
  if (f.polygons.length !== 1 || props.direction != null || props.orientation != null ||
      !normals.some((n, i) => i % 3 === 1 && Math.abs(n) < 1e-6)) return null;
  if (f.polygons[0].reduce((n, ring) => n + ring.length, 0) > MAX_VERTICES) return null;
  const colorIndex = normals.findIndex((n, i) => i % 3 === 1 && n > 0) - 1;
  if (colorIndex < 0) return null;
  const rgb = colors.slice(colorIndex, colorIndex + 3);
  const origin = originAt(f.centroid);
  const rings = f.polygons[0].map((ring) => {
    const points = ring.map((p): [number, number] => {
      const [x, , z] = localPosition(origin, p);
      return [x, z];
    });
    const last = points.at(-1);
    if (last && last[0] === points[0][0] && last[1] === points[0][1]) points.pop();
    return points;
  });
  if (rings.some((ring) => ring.length < 3)) return null;
  const area = rings.reduce((sum, ring, i) => {
    const size = Math.abs(ShapeUtils.area(ring.map(([x, z]) => new Vector2(x, z))));
    return sum + (i ? -size : size);
  }, 0);
  if (!(area > 0)) return null;

  // Every face starts at its own wall, including the edges of courtyards.
  // Preserve tagged height and the plugin's cap on total building height.
  const skeleton = SkeletonBuilder.BuildFromGeoJSON([rings]);
  const run = Math.max(...skeleton.Distances.values());
  if (!(run > 0) || !Number.isFinite(run)) return null;
  const pitch = Math.tan((props.roofAngle ?? 30) * Math.PI / 180);
  const roofHeight = props.roofHeight != null
    ? original.roofHeight
    : Math.min(original.roofHeight, run * pitch);
  if (!(roofHeight > 0)) return null;
  const mesh: Mesh = { positions: [], normals: [], colors: [] };
  let covered = 0;
  for (const edge of skeleton.Edges) {
    const points = Array.from(edge.Polygon, (p) =>
      new Vector3(p.X, skeleton.Distances.get(p) * roofHeight / run, p.Y));
    const faces = ShapeUtils.triangulateShape(points.map((p) => new Vector2(p.x, p.z)), []);
    for (const [i, j, k] of faces) {
      const a = points[i], b = points[j], c = points[k];
      const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
      if (!Number.isFinite(normal.lengthSq())) return null;
      if (Math.abs(normal.y) < 1e-9) continue;
      covered += Math.abs(normal.y) / 2;
      const vertices = normal.y > 0 ? [a, b, c] : [a, c, b];
      if (normal.y < 0) normal.negate();
      normal.normalize();
      for (const p of vertices) {
        mesh.positions.push(p.x, p.y, p.z);
        mesh.normals.push(normal.x, normal.y, normal.z);
        mesh.colors.push(...rgb);
      }
    }
  }
  // Never replace a complete roof with a partial triangulation.
  return Math.abs(covered - area) <= area * 1e-5 ? { mesh, roofHeight } : null;
}

export function createRoofModule(options: RoofsLayerOptions) {
  const roofs = new RoofsModule(options);
  // maplibre-landmarks 0.6.1 has no public mesh hook. Adapt only this instance
  // at the build step, leaving its cache, wall cuts and tile lifecycle intact.
  const builder = roofs as unknown as { build?: Build };
  const build = builder.build?.bind(roofs);
  if (build) {
    builder.build = (f, props, attached) => {
      const original = build(f, props, attached);
      if (!original || props.shape !== 'hipped') return original;
      try {
        return followEaves(f, props, original) ?? original;
      } catch {
        // Degenerate or clipped tile rings can have an ambiguous skeleton.
        return original;
      }
    };
  }
  return roofs;
}

export function createRoofLayer(options: RoofsLayerOptions) {
  return new ModuleLayer(options.id, createRoofModule(options), options);
}
