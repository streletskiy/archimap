import type { Map as LibreMap } from 'maplibre-gl';
import type { MeshStandardMaterial } from 'three';
import { BUILDING_FILLS } from '$shared/building-appearance';
import { buildVisibleBuildingSelectionScopeExpression } from './map-layer-utils.js';

// Each regional source contains both outlines and parts, with stable numeric IDs.
// The plugin groups tile fragments by source layer + ID and writes a wall cut
// only for successfully built meshes. Keep the unmodified walls on any error.
// Match the wall layers. At higher pitch the plugin's distance cutoff can
// also drop roofs still in frame. Keep the per-source building budget instead.
const MIN_ZOOM = 13;
const pending = new WeakMap<LibreMap, Map<string, object>>();
const layerFills = new WeakMap<object, string>();
type RoofFactory = typeof import('./hipped-roofs.js').createRoofLayer;
let loadedFactory: RoofFactory | undefined;
type Palette = {
  fill: string;
  enabled: boolean;
  filter: unknown[] | null;
  materials: Set<MeshStandardMaterial>;
};
const themes = new WeakMap<object, Palette>();

export function roofPalette(map: object): Palette {
  let state = themes.get(map);
  if (!state) {
    state = { fill: BUILDING_FILLS.light, enabled: true, filter: null, materials: new Set() };
    themes.set(map, state);
  }
  return state;
}

export function buildingColorsEnabled(map: LibreMap) {
  return roofPalette(map).enabled;
}

// Keep the vertex colours and geometry cached when switching to monochrome.
function paintMaterial(material: MeshStandardMaterial, state: Palette) {
  const useVertices = state.enabled || state.filter !== null;
  if (material.vertexColors !== useVertices) {
    material.vertexColors = useVertices;
    material.needsUpdate = true;
  }
  material.color.set(useVertices ? '#ffffff' : state.fill);
}

// Keep the expression even while the 3D layer is detached or still loading.
export function setRoofFilter(map: object | null | undefined, filter: unknown[] | null) {
  if (!map) return;
  const state = roofPalette(map);
  if (state.filter === filter) return;
  state.filter = filter;
  for (const material of state.materials) paintMaterial(material, state);
  (map as LibreMap).triggerRepaint?.();
}

export function registerRoofMaterial(map: LibreMap, material: MeshStandardMaterial) {
  const state = roofPalette(map);
  state.materials.add(material);
  paintMaterial(material, state);
  return () => state.materials.delete(material);
}

export function removeBuildingRoofs(map: LibreMap, source: string) {
  const id = source + '-roofs';
  pending.get(map)?.delete(id);
  if (map.getLayer(id)) map.removeLayer(id);
  if (map.getLayer(source + '-flat-roofs')) map.removeLayer(source + '-flat-roofs');
}

export function setRoofTheme(map: LibreMap, fill: string, enabled = buildingColorsEnabled(map)) {
  const state = roofPalette(map);
  if (state.fill === fill && state.enabled === enabled) return;
  state.fill = fill;
  state.enabled = enabled;
  for (const material of state.materials) paintMaterial(material, state);
  map.triggerRepaint?.();
}

export function syncBuildingRoofs(map: LibreMap, wallId: string, enabled: boolean) {
  const wall = map.getLayer(wallId);
  if (!wall || !('source' in wall)) return;
  const source = wall.source;
  const id = source + '-roofs';
  if (!enabled) {
    removeBuildingRoofs(map, source);
    return;
  }
  const { fill, enabled: colored } = roofPalette(map);
  // The mesh builder bakes the theme fallback into untagged faces. Replace the
  // custom layer only on a real theme change, reusing the loaded source tiles.
  const current = map.getLayer(id);
  if (current && layerFills.get(current) !== fill) map.removeLayer(id);
  const before = source + '-filter-highlight-extrusion';
  const cap = source + '-flat-roofs';
  if (!map.getLayer(cap)) {
    // The extrusion already has a top in its facade colour. Cover it only
    // when the flat roof has an explicit colour of its own.
    map.addLayer({
      id: cap,
      source,
      ...(wall.sourceLayer ? { 'source-layer': wall.sourceLayer } : {}),
      type: 'fill-extrusion',
      minzoom: 13,
      layout: { visibility: colored ? 'visible' : 'none' },
      filter: [
        'all',
        ['!', ['has', 'render_roof_shape']],
        ['has', 'render_roof_color'],
        buildVisibleBuildingSelectionScopeExpression()
      ] as unknown as Parameters<LibreMap['setFilter']>[1],
      paint: {
        'fill-extrusion-color': ['to-color', ['get', 'render_roof_color'], fill],
        'fill-extrusion-base': ['get', 'render_height_m'],
        'fill-extrusion-height': ['get', 'render_height_m'],
        'fill-extrusion-vertical-gradient': false
      }
    }, before);
  }
  if (typeof window === 'undefined' || map.getLayer(id) || pending.get(map)?.has(id)) return;
  if (!pending.has(map)) pending.set(map, new Map());
  const active = pending.get(map)!;
  const request = {};
  active.set(id, request);
  const attach = (createRoofLayer: RoofFactory) => {
    if (active.get(id) !== request) return;
    active.delete(id);
    if (!map.getLayer(wallId) || map.getLayer(id)) return;
    const partId = source + '-part-extrusion';
    const { fill } = roofPalette(map);
    const roofs = createRoofLayer({
      id,
      source,
      extrusionLayer: [wallId, partId],
      fields: {
        height: 'render_roof_top_m',
        num_floors: 'render_roof_floors',
        min_height: 'render_min_height_m',
        has_parts: 'render_hide_base_when_parts',
        roof_shape: 'render_roof_shape',
        roof_height: 'render_roof_height_m',
        roof_angle: 'render_roof_angle',
        roof_direction: 'render_roof_direction',
        roof_orientation: 'render_roof_orientation',
        roof_color: fill === BUILDING_FILLS.dark ? 'render_roof_dark_color' : 'render_roof_color',
        facade_color: 'render_facade_color',
        roof_material: 'render_unused',
        facade_material: 'render_unused'
      },
      minZoom: MIN_ZOOM,
      farCutoff: false,
      debounceMs: 16,
      maxBuildings: 600,
      // The renderer owns facade paint. Wrapping it again on style changes
      // would alternate between two colours while tiles are loading.
      wallColors: false,
      gableColor: fill
    });
    map.addLayer(roofs, before);
    const layer = map.getLayer(id);
    if (layer) layerFills.set(layer, fill);
  };
  // After first use, replace a themed layer in the same frame. Even a cached
  // dynamic import can resolve after MapLibre paints an empty frame.
  if (loadedFactory) return attach(loadedFactory);
  void import('./hipped-roofs.js').then(({ createRoofLayer }) => {
    loadedFactory = createRoofLayer;
    attach(createRoofLayer);
  }).catch((error) => {
    if (active.get(id) === request) active.delete(id);
    console.warn('Unable to load 3D building roofs', error);
  });
}
