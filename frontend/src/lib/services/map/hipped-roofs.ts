import {
  ModuleLayer, RoofsModule, localPosition, originAt, type LngLat, type RoofsLayerOptions
} from 'maplibre-landmarks';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { SkeletonBuilder } from 'straight-skeleton';
import { type BufferAttribute, Color, ShapeUtils, Vector2, Vector3 } from 'three';
import { BUILDING_FILLS } from '$shared/building-appearance';
import { registerRoofMaterial, roofPalette } from './building-roofs.js';

type Point = [number, number];
type Footprint = { id: string | number; centroid: LngLat; polygons: LngLat[][][]; properties: Record<string, unknown> };
type Roof = {
  shape: string;
  wallColor: string;
  roofColor: string;
  roofHeight?: number;
  roofAngle?: number;
  direction?: number;
  orientation?: string;
};
type Mesh = { positions: number[]; normals: number[]; colors: number[] };
type Built = { roofHeight: number; mesh: Mesh };
type Build = (footprint: Footprint, props: Roof, attached?: LngLat[]) => Built | null;

// Bound geometry work on the map's render thread.
const MAX_VERTICES = 128;

function addFace(mesh: Mesh, a: Vector3, b: Vector3, c: Vector3) {
  const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
  const area = Math.abs(normal.y) / 2;
  if (!Number.isFinite(normal.lengthSq())) return NaN;
  if (normal.lengthSq() < 1e-18) return 0;
  if (normal.y < 0) {
    [b, c] = [c, b];
    normal.negate();
  }
  normal.normalize();
  for (const p of [a, b, c]) {
    mesh.positions.push(p.x, p.y, p.z);
    mesh.normals.push(normal.x, normal.y, normal.z);
  }
  return area;
}

function ridgeHeight(run: number, props: Roof, original: Built) {
  if (props.roofHeight != null) return original.roofHeight;
  return Math.min(original.roofHeight, run * Math.tan((props.roofAngle ?? 30) * Math.PI / 180));
}

// For long narrow walls the enclosing rectangle can put the ridge on an eave.
// Pair the two eaves from gable to gable, keeping every bend on either side.
function gabledStrip(ring: Point[], area: number, props: Roof, original: Built): Built | null {
  const pts = ring.map(([x, z]) => new Vector3(x, 0, z));
  const edges = pts.map((p, i) => pts[(i + 1) % pts.length].clone().sub(p));
  const axis = edges.reduce((a, b) => a.lengthSq() > b.lengthSq() ? a : b).clone().normalize();
  const along = pts.map((p) => p.dot(axis));
  const span = Math.max(...along) - Math.min(...along);
  const width = area / span;
  if (width < 0.5 || span < 8 * width) return null;

  // Choose the outermost transverse edges, ignoring short steps along the sides.
  const ends = edges.map((edge, i) => ({
    i, t: along[i] + edge.dot(axis) / 2, length: edge.length()
  })).filter(({ i, length }) => length > width * 0.45 && Math.abs(edges[i].dot(axis)) < length * 0.6)
    .sort((a, b) => a.t - b.t);
  if (ends.length < 2 || ends.at(-1).t - ends[0].t < span - width) return null;
  const start = ends[0].i, end = ends.at(-1).i;
  const side = (from: number, to: number) => {
    const points = pts.concat(pts).slice(from + 1, (to > from ? to : to + pts.length) + 1);
    if (points[0].dot(axis) > points.at(-1).dot(axis)) points.reverse();
    return points.map((p) => ({ p, t: p.dot(axis) }));
  };
  const left = side(start, end), right = side(end, start);
  const first = Math.max(left[0].t, right[0].t), last = Math.min(left.at(-1).t, right.at(-1).t);
  // Cut across both eaves at each bend. Bracket transverse steps so the ridge
  // can change direction smoothly without folding a roof face back on itself.
  const stops = new Set<number>();
  const steps: number[] = [];
  for (const chain of [left, right]) {
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1], b = chain[i];
      if (b.t - a.t < 0.6 * a.p.distanceTo(b.p)) {
        const mid = (a.t + b.t) / 2;
        steps.push(mid);
        stops.add(mid - width);
        stops.add(mid + width);
      } else {
        stops.add(a.t);
        stops.add(b.t);
      }
    }
  }
  const cuts = [...stops].filter((t) => t > first + width / 2 && t < last - width / 2 &&
    steps.every((mid) => Math.abs(mid - t) > width / 2)).sort((a, b) => a - b);
  const sections = (chain: typeof left) => {
    let i = 1;
    return [...cuts, Infinity].map((t) => {
      const points: Vector3[] = [];
      while (i < chain.length && chain[i].t <= t) points.push(chain[i++].p);
      if (i < chain.length && chain[i - 1].t !== t) {
        const a = chain[i - 1], b = chain[i];
        points.push(a.p.clone().lerp(b.p, (t - a.t) / (b.t - a.t)));
      }
      return points;
    });
  };
  const l = sections(left), r = sections(right);
  const roofHeight = ridgeHeight(width / 2, props, original);
  const mesh: Mesh = { positions: [], normals: [], colors: [] };
  let covered = 0;
  const panel = (corners: Vector3[]) => {
    for (const [i, j, k] of ShapeUtils.triangulateShape(corners.map((p) => new Vector2(p.x, p.z)), [])) {
      covered += addFace(mesh, corners[i], corners[j], corners[k]);
    }
  };
  let a = left[0].p, b = right[0].p;
  let top = a.clone().lerp(b, 0.5).setY(roofHeight);
  addFace(mesh, a, b, top);
  for (let i = 0; i < l.length; i++) {
    const u = a, v = b;
    a = l[i].at(-1);
    b = r[i].at(-1);
    if (a.distanceTo(b) > width * 2 || a.distanceTo(b) < width * 0.4) return null;
    const ridge = a.clone().lerp(b, 0.5).setY(roofHeight);
    panel([u, ...l[i], ridge, top]);
    panel([v, ...r[i], ridge, top]);
    top = ridge;
  }
  addFace(mesh, b, a, top);
  return Math.abs(covered - area) <= area * 1e-5 ? { mesh, roofHeight } : null;
}

// A single ridge fits a rectangular block and small setbacks. A U-, L- or
// E-shaped building needs separate ridges along its wings. Check the footprint
// against boxes aligned to each edge so a rotated rectangle stays a gable.
function hasWings(ring: Point[], area: number) {
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i], next = ring[(i + 1) % ring.length];
    const dx = next[0] - x, dz = next[1] - z;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq < 1e-8) continue;
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (const [px, pz] of ring) {
      const u = px * dx + pz * dz, v = pz * dx - px * dz;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    if (area * lengthSq >= 0.85 * (maxU - minU) * (maxV - minV)) return false;
  }
  return true;
}

// Buffered tile edges can leave pairs of almost coincident points on an
// otherwise straight wall. A tiny edge can break a skeleton event queue.
// Only simplify the copy used by the roof, keeping corners and courtyard rings.
function removeTileSeams(ring: Point[]) {
  for (let i = ring.length - 1; i >= 0 && ring.length > 3; i--) {
    const [x, z] = ring[(i + ring.length - 1) % ring.length];
    const [u, v] = ring[i];
    const next = ring[(i + 1) % ring.length];
    const dx = next[0] - x, dz = next[1] - z;
    const t = Math.max(0, Math.min(1, ((u - x) * dx + (v - z) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(u - x - t * dx, v - z - t * dz) <= 0.1) {
      ring.splice(i, 1);
    }
  }
}

function followEaves(f: Footprint, props: Roof, original: Built): Built | null {
  const { normals } = original.mesh;
  if (f.polygons.length !== 1 || props.direction != null || props.orientation === 'across') return null;
  if ((props.shape === 'hipped' || props.shape === 'mansard') && (props.orientation != null ||
      !normals.some((n, i) => i % 3 === 1 && Math.abs(n) < 1e-6))) return null;
  if (f.polygons[0].reduce((n, ring) => n + ring.length, 0) > MAX_VERTICES) return null;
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
  if (props.shape === 'gabled') {
    if (rings.length === 1) {
      if (rings[0].length <= 4) return null;
      const area = ringArea(rings[0]);
      const strip = gabledStrip(rings[0], area, props, original);
      if (strip) return strip;
      if (!hasWings(rings[0], area)) return null;
    }
    if (props.orientation != null) return null;
  }

  // Keep all original eaves when the unmodified footprint triangulates.
  try {
    const built = buildSkeleton(rings, props, original);
    if (built) return built;
  } catch {
    // Retry once if the tile join produced redundant points.
  }
  const count = rings.reduce((sum, ring) => sum + ring.length, 0);
  for (const ring of rings) removeTileSeams(ring);
  if (count === rings.reduce((sum, ring) => sum + ring.length, 0)) return null;
  return buildSkeleton(rings, props, original);
}

function ringArea(ring: Point[]) {
  return Math.abs(ShapeUtils.area(ring.map(([x, z]) => new Vector2(x, z))));
}

// Match the two slopes of the landmarks mansard profile. Split each triangle
// at one third of the local run so the slope break stays level around corners.
function addMansardFace(mesh: Mesh, points: Vector3[], height: number) {
  const [a, b, c] = points.sort((p, q) => p.y - q.y);
  const bend = height / 3;
  const lift = (p: Vector3) => new Vector3(p.x, Math.min(1.8 * p.y, 0.4 * height + 0.6 * p.y), p.z);
  const low = lift(a), middle = lift(b), high = lift(c);
  if (c.y <= bend || a.y >= bend) return addFace(mesh, low, middle, high);
  const split = (p: Vector3, q: Vector3) => lift(p.clone().lerp(q, (bend - p.y) / (q.y - p.y)));
  const edge = split(a, c);
  const other = b.y < bend ? split(b, c) : split(a, b);
  return addFace(mesh, low, edge, other) + addFace(mesh, high, edge, other)
    + addFace(mesh, b.y < bend ? low : high, middle, other);
}

// Every face starts at its own wall, including the edges of courtyards.
// Preserve tagged height and the plugin's cap on total building height.
function buildSkeleton(rings: Point[][], props: Roof, original: Built): Built | null {
  const area = rings.reduce((sum, ring, i) => sum + (i ? -1 : 1) * ringArea(ring), 0);
  if (!(area > 0)) return null;
  const skeleton = SkeletonBuilder.BuildFromGeoJSON([rings]);
  const run = Math.max(...skeleton.Distances.values());
  if (!(run > 0) || !Number.isFinite(run)) return null;
  const roofHeight = ridgeHeight(run, props, original);
  if (!(roofHeight > 0)) return null;
  const mesh: Mesh = { positions: [], normals: [], colors: [] };
  let covered = 0;
  for (const edge of skeleton.Edges) {
    const points = Array.from(edge.Polygon, (p) =>
      new Vector3(p.X, skeleton.Distances.get(p) * roofHeight / run, p.Y));
    const faces = ShapeUtils.triangulateShape(points.map((p) => new Vector2(p.x, p.z)), []);
    for (const [i, j, k] of faces) {
      covered += props.shape === 'mansard'
        ? addMansardFace(mesh, [points[i], points[j], points[k]], roofHeight)
        : addFace(mesh, points[i], points[j], points[k]);
    }
  }
  // Never replace a complete roof with a partial triangulation.
  return Math.abs(covered - area) <= area * 1e-5 ? { mesh, roofHeight } : null;
}

function paintRoof(mesh: Mesh, properties: Footprint['properties'], props: Roof) {
  // Shaped roofs without a colour tag carry the two theme defaults in PMTiles.
  // A real colour, including either of those greys, is the same in both themes.
  const tagged = properties.render_roof_color &&
    !(properties.render_roof_color === BUILDING_FILLS.light &&
      properties.render_roof_dark_color === BUILDING_FILLS.dark);
  // wallColor is already toned to match the fill-extrusion expression. Replace
  // the plugin's per-ID brightness variation once, before the mesh is cached.
  const wall = new Color(props.wallColor);
  const roof = tagged ? new Color(props.roofColor) : wall;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const vertical = Math.abs(mesh.normals[i + 1]) < 1e-6;
    (vertical ? wall : roof).toArray(mesh.colors, i);
  }
}

type RoofBatch = { footprint: Footprint; built: Built };
const expressions = new WeakMap<unknown[], ReturnType<typeof createExpression>>();

// RoofsModule merges the cached meshes in drawn order. Update only its
// display buffer so clearing the filter restores the exact original colors.
export function paintRoofBatch(attribute: BufferAttribute, batch: Iterable<RoofBatch>, filter: unknown[] | null, fill: string) {
  let compiled = filter && expressions.get(filter);
  if (filter && !compiled) {
    compiled = createExpression(filter, 'roof-filter');
    expressions.set(filter, compiled);
  }
  const color = new Color();
  let offset = 0;
  for (const { footprint, built } of batch) {
    const { colors } = built.mesh;
    if (filter) {
      const match = compiled?.result === 'success'
        ? compiled.value.evaluate({ zoom: 0 }, { type: 'Polygon', id: footprint.id, properties: footprint.properties })
        : null;
      color.set(match && match !== 'transparent' ? match : fill);
      for (let i = 0; i < colors.length; i += 3) color.toArray(attribute.array, offset + i);
    } else {
      attribute.array.set(colors, offset);
    }
    offset += colors.length;
  }
  attribute.needsUpdate = true;
}

class BuildingRoofs extends RoofsModule {
  private map?: Parameters<RoofsModule['onAdd']>[0]['map'];
  private lastAttribute?: BufferAttribute;
  private lastFilter: unknown[] | null = null;
  private lastFill = '';

  override place(origin: Parameters<RoofsModule['place']>[0]) {
    super.place(origin);
    if (!this.map) return;
    const { filter, fill } = roofPalette(this.map);
    if (!filter && !this.lastFilter) return;
    // The pinned plugin replaces the color attribute on every tile merge.
    const batch = this as unknown as {
      mesh?: { geometry: { getAttribute(name: string): BufferAttribute } };
      drawn: Map<string, RoofBatch>;
    };
    const attribute = batch.mesh?.geometry.getAttribute('color');
    if (!attribute || (this.lastAttribute === attribute && this.lastFilter === filter && this.lastFill === fill)) return;
    paintRoofBatch(attribute, batch.drawn.values(), filter, fill);
    this.lastAttribute = attribute;
    this.lastFilter = filter;
    this.lastFill = fill;
  }

  private unregisterMaterial?: () => void;

  override onRemove() {
    this.unregisterMaterial?.();
    this.unregisterMaterial = undefined;
    this.map = undefined;
    this.lastAttribute = undefined;
    this.lastFilter = null;
    super.onRemove();
  }

  override onAdd(ctx: Parameters<RoofsModule['onAdd']>[0]) {
    super.onAdd(ctx);
    this.map = ctx.map;
    // Only the roof scene uses Three.js lighting. Keep its sun and sky
    // neutral like MapLibre's walls while retaining the relief of each slope.
    ctx.scene.traverse((node) => {
      if (node.isMesh && node.material?.isMeshStandardMaterial) {
        this.unregisterMaterial = registerRoofMaterial(ctx.map, node.material);
      } else if (node.isDirectionalLight) {
        node.color.setHex(0xffffff);
        node.intensity = 2;
      } else if (node.isHemisphereLight) {
        node.color.setScalar(0.8);
        node.groundColor.setScalar(0.55);
      }
    });
  }
}

export function createRoofModule(options: RoofsLayerOptions) {
  const roofs = new BuildingRoofs(options);
  // maplibre-landmarks 0.6.1 has no public mesh hook. Adapt only this instance
  // at the build step, leaving its cache, wall cuts and tile lifecycle intact.
  const builder = roofs as unknown as { build?: Build };
  const build = builder.build?.bind(roofs);
  if (build) {
    builder.build = (f, props, attached) => {
      const original = build(f, props, attached);
      if (!original) return null;
      let built = original;
      if (props.shape === 'hipped' || props.shape === 'gabled' || props.shape === 'mansard') {
        try {
          built = followEaves(f, props, original) ?? original;
        } catch {
          // Degenerate or clipped tile rings can have an ambiguous skeleton.
        }
      }
      paintRoof(built.mesh, f.properties, props);
      return built;
    };
  }
  return roofs;
}

export function createRoofLayer(options: RoofsLayerOptions) {
  return new ModuleLayer(options.id, createRoofModule(options), options);
}
