import type { Map as LibreMap } from 'maplibre-gl';
import { BUILDING_FILLS } from '$shared/building-appearance';
import { buildVisibleBuildingSelectionScopeExpression } from './map-layer-utils.js';

// Each regional source contains both outlines and parts, with stable numeric IDs.
// The plugin groups tile fragments by source layer + ID and writes a wall cut
// only for successfully built meshes. Keep the unmodified walls on any error.
const MIN_ZOOM = 15;
const pending = new WeakMap<LibreMap, Map<string, object>>();
const themes = new WeakMap<LibreMap, string>();

export function removeBuildingRoofs(map: LibreMap, source: string) {
  const id = source + '-roofs';
  pending.get(map)?.delete(id);
  if (map.getLayer(id)) map.removeLayer(id);
  if (map.getLayer(source + '-flat-roofs')) map.removeLayer(source + '-flat-roofs');
}

export function setRoofTheme(map: LibreMap, fill: string) {
  themes.set(map, fill);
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
  const fill = themes.get(map) ?? BUILDING_FILLS.light;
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
  void import('./hipped-roofs.js').then(({ createRoofLayer }) => {
    if (active.get(id) !== request) return;
    active.delete(id);
    if (!map.getLayer(wallId) || map.getLayer(id)) return;
    const partId = source + '-part-extrusion';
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
      maxBuildings: 600,
      // The renderer owns facade paint. Wrapping it again on style changes
      // would alternate between two colours while tiles are loading.
      wallColors: false,
      gableColor: fill
    });
    map.addLayer(roofs, before);
  }).catch((error) => {
    if (active.get(id) === request) active.delete(id);
    console.warn('Unable to load 3D building roofs', error);
  });
}
