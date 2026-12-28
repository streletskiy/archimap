const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

let importCounter = 0;

async function loadMapLayerUtils() {
  const modulePath = path.join(process.cwd(), 'frontend', 'src', 'lib', 'services', 'map', 'map-layer-utils.ts');
  return import(`${pathToFileURL(modulePath).href}?v=${(importCounter += 1)}`);
}

function createMapStub({ styleLoaded = true } = {}) {
  const sources = new Map();
  const layers = new Map();
  const addedLayers = [];
  const layoutCalls = [];
  const filterCalls = [];
  const moveCalls = [];

  function setLayerOrder(entries) {
    layers.clear();
    for (const [layerId, layer] of entries) {
      layers.set(layerId, layer);
    }
  }

  return {
    addedLayers,
    layoutCalls,
    filterCalls,
    moveCalls,
    layers,
    sources,
    getSource(sourceId) {
      return sources.get(sourceId) || null;
    },
    addSource(sourceId, source) {
      sources.set(sourceId, source);
    },
    getLayer(layerId) {
      return layers.get(layerId) || null;
    },
    addLayer(layer) {
      const nextLayers = Array.from(layers.entries()).filter(([existingLayerId]) => existingLayerId !== layer.id);
      nextLayers.push([layer.id, layer]);
      setLayerOrder(nextLayers);
      addedLayers.push(layer);
    },
    getStyle() {
      return {
        layers: Array.from(layers.values())
      };
    },
    removeLayer(layerId) {
      layers.delete(layerId);
    },
    removeSource(sourceId) {
      sources.delete(sourceId);
    },
    setPaintProperty(layerId, name, value) {
      const layer = layers.get(layerId);
      if (layer) {
        layer.paint = layer.paint || {};
        layer.paint[name] = value;
      }
    },
    setLayoutProperty(layerId, name, value) {
      layoutCalls.push({ layerId, name, value });
      const layer = layers.get(layerId);
      if (layer) {
        layer.layout = layer.layout || {};
        layer.layout[name] = value;
      }
    },
    setFilter(layerId, filter) {
      filterCalls.push({ layerId, filter });
      const layer = layers.get(layerId);
      if (layer) {
        layer.filter = filter;
      }
    },
    isStyleLoaded() {
      return styleLoaded;
    },
    off() {},
    on() {},
    moveLayer(layerId, beforeId) {
      const layer = layers.get(layerId);
      if (!layer) return;
      const nextLayers = Array.from(layers.entries()).filter(([existingLayerId]) => existingLayerId !== layerId);
      const beforeIndex = beforeId ? nextLayers.findIndex(([existingLayerId]) => existingLayerId === beforeId) : -1;
      if (beforeIndex >= 0) {
        nextLayers.splice(beforeIndex, 0, [layerId, layer]);
      } else {
        nextLayers.push([layerId, layer]);
      }
      setLayerOrder(nextLayers);
      moveCalls.push({ layerId, beforeId });
    }
  };
}

test('ensureRegionBuildingSourceAndLayers adds building and part layers in stable order', async () => {
  const { ensureRegionBuildingSourceAndLayers } = await loadMapLayerUtils();
  const map = createMapStub();

  ensureRegionBuildingSourceAndLayers({
    map,
    region: {
      id: 7,
      url: '/regions/demo.pmtiles',
      sourceLayer: 'buildings'
    },
    buildingPaint: {
      fillColor: '#d3d3d1',
      fillOpacity: 1,
      lineColor: '#a9a9a9',
      lineWidth: 0.9,
      lineOpacity: 1
    },
    origin: 'http://localhost'
  });

  assert.deepEqual(
    map.addedLayers.map((layer) => layer.id),
    [
      'region-buildings-7-extrusion',
      'region-buildings-7-fill',
      'region-buildings-7-line',
      'region-buildings-7-part-extrusion',
      'region-buildings-7-part-fill',
      'region-buildings-7-part-line',
      'region-buildings-7-filter-highlight-extrusion',
      'region-buildings-7-filter-highlight-fill',
      'region-buildings-7-filter-highlight-line',
      'region-buildings-7-part-filter-highlight-extrusion',
      'region-buildings-7-part-filter-highlight-fill',
      'region-buildings-7-part-filter-highlight-line',
      'region-buildings-7-hover-extrusion',
      'region-buildings-7-hover-fill',
      'region-buildings-7-hover-line',
      'region-buildings-7-selected-extrusion',
      'region-buildings-7-selected-fill',
      'region-buildings-7-selected-line'
    ]
  );
  assert.deepEqual(map.layers.get('region-buildings-7-fill').filter, [
    'any',
    ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_remainder'],
    [
      'all',
      ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building'],
      ['!=', ['coalesce', ['to-number', ['get', 'render_hide_base_when_parts']], 0], 1]
    ]
  ]);
  assert.deepEqual(map.layers.get('region-buildings-7-line').filter, [
    'any',
    ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_remainder'],
    [
      'all',
      ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building'],
      ['!=', ['coalesce', ['to-number', ['get', 'render_hide_base_when_parts']], 0], 1]
    ]
  ]);
  assert.deepEqual(map.layers.get('region-buildings-7-part-fill').filter, [
    '==',
    ['coalesce', ['get', 'feature_kind'], 'building'],
    'building_part'
  ]);
  assert.equal(map.layers.get('region-buildings-7-fill').paint['fill-opacity'], 1);
  assert.equal(map.layers.get('region-buildings-7-line').paint['line-opacity'], 1);
  assert.equal(map.layers.get('region-buildings-7-part-fill').paint['fill-opacity'], 1);
  assert.equal(map.layers.get('region-buildings-7-part-line').paint['line-opacity'], 1);
  assert.equal(map.layers.get('region-buildings-7-part-filter-highlight-fill').paint['fill-opacity'], 0);
  assert.equal(map.layers.get('region-buildings-7-part-filter-highlight-line').paint['line-opacity'], 0);
  assert.equal(map.layers.get('region-buildings-7-extrusion').paint['fill-extrusion-vertical-gradient'], false);
  assert.equal(map.layers.get('region-buildings-7-part-extrusion').paint['fill-extrusion-vertical-gradient'], false);
  assert.equal(map.layers.get('region-buildings-7-hover-extrusion').paint['fill-extrusion-color'], '#c8bcae');
  assert.equal(map.layers.get('region-buildings-7-hover-extrusion').paint['fill-extrusion-opacity'], 0.3);
  assert.equal(map.layers.get('region-buildings-7-hover-extrusion').paint['fill-extrusion-vertical-gradient'], false);
  assert.equal(map.layers.get('region-buildings-7-hover-fill').paint['fill-color'], '#c8bcae');
  assert.equal(map.layers.get('region-buildings-7-hover-fill').paint['fill-opacity'], 0.3);
  assert.equal(map.layers.get('region-buildings-7-hover-line').paint['line-color'], '#7d7063');
  assert.equal(map.layers.get('region-buildings-7-hover-line').paint['line-width'], 1.2);
  assert.equal(map.layers.get('region-buildings-7-selected-extrusion').paint['fill-extrusion-color'], '#6d655b');
  assert.equal(map.layers.get('region-buildings-7-selected-extrusion').paint['fill-extrusion-opacity'], 0.72);
  assert.equal(
    map.layers.get('region-buildings-7-selected-extrusion').paint['fill-extrusion-vertical-gradient'],
    false
  );
  assert.equal(map.layers.get('region-buildings-7-part-fill').layout.visibility, 'visible');
  assert.equal(map.layers.get('region-buildings-7-part-line').layout.visibility, 'visible');
  assert.equal(map.layers.get('region-buildings-7-part-filter-highlight-extrusion').layout.visibility, 'none');
  assert.equal(map.layers.get('region-buildings-7-part-filter-highlight-fill').layout.visibility, 'none');
  assert.equal(map.layers.get('region-buildings-7-part-filter-highlight-line').layout.visibility, 'none');
});

test('getBasemapBuildingLayerIds resolves provider-specific base building layers', async () => {
  const { getBasemapBuildingLayerIds, getBasemapSuppressedLayerIds } = await loadMapLayerUtils();

  assert.deepEqual(getBasemapBuildingLayerIds('carto'), ['building', 'building-top']);
  assert.deepEqual(getBasemapBuildingLayerIds('maptiler'), ['Building']);
  assert.deepEqual(getBasemapBuildingLayerIds('custom'), ['buildings']);
  assert.deepEqual(getBasemapBuildingLayerIds('unknown'), ['building', 'building-top']);
  assert.deepEqual(getBasemapSuppressedLayerIds('carto'), []);
  assert.deepEqual(getBasemapSuppressedLayerIds('maptiler'), ['Building 3D']);
  assert.deepEqual(getBasemapSuppressedLayerIds('custom'), ['pois']);
});

test('ensureOverpassBuildingSourceAndLayers applies the same selected styling as pmtiles layers', async () => {
  const { ensureOverpassBuildingSourceAndLayers } = await loadMapLayerUtils();
  const map = createMapStub();

  ensureOverpassBuildingSourceAndLayers({
    map,
    data: {
      type: 'FeatureCollection',
      features: []
    },
    buildingPaint: {
      fillColor: '#d3d3d1',
      fillOpacity: 1,
      lineColor: '#a9a9a9',
      lineWidth: 0.9,
      lineOpacity: 1
    }
  });

  assert.equal(map.layers.get('overpass-buildings-source-fill').paint['fill-color'], '#d3d3d1');
  assert.equal(map.layers.get('overpass-buildings-source-fill').paint['fill-opacity'], 1);
  assert.equal(map.layers.get('overpass-buildings-source-line').paint['line-color'], '#a9a9a9');
  assert.equal(map.layers.get('overpass-buildings-source-line').paint['line-width'], 0.9);
  assert.equal(map.layers.get('overpass-buildings-source-selected-fill').paint['fill-color'], '#6d655b');
  assert.equal(map.layers.get('overpass-buildings-source-selected-fill').paint['fill-opacity'], 0.72);
  assert.equal(map.layers.get('overpass-buildings-source-extrusion').paint['fill-extrusion-vertical-gradient'], false);
  assert.equal(map.layers.get('overpass-buildings-source-selected-extrusion').paint['fill-extrusion-color'], '#6d655b');
  assert.equal(map.layers.get('overpass-buildings-source-selected-extrusion').paint['fill-extrusion-opacity'], 0.72);
  assert.equal(
    map.layers.get('overpass-buildings-source-selected-extrusion').paint['fill-extrusion-vertical-gradient'],
    false
  );
  assert.equal(map.layers.get('overpass-buildings-source-selected-line').paint['line-color'], '#3d3832');
  assert.equal(map.layers.get('overpass-buildings-source-selected-line').paint['line-width'], 2.2);
  assert.equal(map.layers.get('overpass-buildings-source-selected-line').paint['line-opacity'], 1);
});

test('applyBuildingThemePaint updates hover layers with hover theme paint', async () => {
  const { applyBuildingThemePaint } = await loadMapLayerUtils();
  const map = createMapStub();
  map.addLayer({ id: 'region-buildings-7-hover-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-hover-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-hover-line', type: 'line', paint: {} });

  applyBuildingThemePaint({
    map,
    theme: 'dark',
    hoverExtrusionLayerIds: ['region-buildings-7-hover-extrusion'],
    hoverFillLayerIds: ['region-buildings-7-hover-fill'],
    hoverLineLayerIds: ['region-buildings-7-hover-line']
  });

  assert.equal(map.layers.get('region-buildings-7-hover-extrusion').paint['fill-extrusion-color'], '#7189a4');
  assert.equal(map.layers.get('region-buildings-7-hover-extrusion').paint['fill-extrusion-opacity'], 0.3);
  assert.equal(map.layers.get('region-buildings-7-hover-fill').paint['fill-color'], '#7189a4');
  assert.equal(map.layers.get('region-buildings-7-hover-fill').paint['fill-opacity'], 0.3);
  assert.equal(map.layers.get('region-buildings-7-hover-line').paint['line-color'], '#d7e1ea');
  assert.equal(map.layers.get('region-buildings-7-hover-line').paint['line-width'], 1.2);
  assert.equal(map.layers.get('region-buildings-7-hover-line').paint['line-opacity'], 0.9);
});

test('ensureRegionBuildingSourceAndLayers applies initial hidden state for building parts', async () => {
  const { ensureRegionBuildingSourceAndLayers } = await loadMapLayerUtils();
  const map = createMapStub();

  ensureRegionBuildingSourceAndLayers({
    map,
    region: {
      id: 9,
      url: '/regions/demo.pmtiles',
      sourceLayer: 'buildings'
    },
    buildingPaint: {
      fillColor: '#d3d3d1',
      fillOpacity: 1,
      lineColor: '#a9a9a9',
      lineWidth: 0.9,
      lineOpacity: 1
    },
    origin: 'http://localhost',
    buildingPartsVisible: false,
    buildingPartHighlightVisible: false
  });

  assert.equal(map.layers.get('region-buildings-9-part-fill').layout.visibility, 'none');
  assert.equal(map.layers.get('region-buildings-9-part-line').layout.visibility, 'none');
  assert.equal(map.layers.get('region-buildings-9-part-filter-highlight-extrusion').layout.visibility, 'none');
  assert.equal(map.layers.get('region-buildings-9-part-filter-highlight-fill').layout.visibility, 'none');
  assert.equal(map.layers.get('region-buildings-9-part-filter-highlight-line').layout.visibility, 'none');
});

test('buildRegionBuildingHighlightFilterExpression excludes building parts when hidden', async () => {
  const { buildRegionBuildingHighlightFilterExpression } = await loadMapLayerUtils();

  assert.deepEqual(
    buildRegionBuildingHighlightFilterExpression({
      featureIds: [11],
      showBuildingParts: false
    }),
    [
      'all',
      ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building'],
      ['match', ['get', 'osm_key'], ['relation/5'], true, false]
    ]
  );
});

test('buildRegionBuildingHighlightFilterExpression keeps visible remainders when building parts are shown', async () => {
  const { buildRegionBuildingHighlightFilterExpression } = await loadMapLayerUtils();

  assert.deepEqual(
    buildRegionBuildingHighlightFilterExpression({
      featureIds: [11],
      showBuildingParts: true
    }),
    [
      'all',
      [
        'any',
        [
          'any',
          ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_remainder'],
          [
            'all',
            ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building'],
            ['!=', ['coalesce', ['to-number', ['get', 'render_hide_base_when_parts']], 0], 1]
          ]
        ],
        ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_part']
      ],
      ['match', ['get', 'osm_key'], ['relation/5'], true, false]
    ]
  );
});

test('applyBuildingPartsLayerVisibility toggles part layer visibility together', async () => {
  const { applyBuildingPartsLayerVisibility } = await loadMapLayerUtils();
  const map = createMapStub();
  map.addLayer({ id: 'region-buildings-7-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-filter-highlight-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-filter-highlight-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-filter-highlight-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-filter-highlight-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-filter-highlight-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-filter-highlight-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-hover-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-hover-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-hover-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-selected-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-selected-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-selected-line', type: 'line', paint: {} });

  applyBuildingPartsLayerVisibility({
    map,
    partVisible: false,
    fillLayerIds: ['region-buildings-7-fill'],
    extrusionLayerIds: ['region-buildings-7-extrusion'],
    lineLayerIds: ['region-buildings-7-line'],
    filterHighlightExtrusionLayerIds: ['region-buildings-7-filter-highlight-extrusion'],
    filterHighlightFillLayerIds: ['region-buildings-7-filter-highlight-fill'],
    filterHighlightLineLayerIds: ['region-buildings-7-filter-highlight-line'],
    partFillLayerIds: ['region-buildings-7-part-fill'],
    partExtrusionLayerIds: ['region-buildings-7-part-extrusion'],
    partLineLayerIds: ['region-buildings-7-part-line'],
    partFilterHighlightExtrusionLayerIds: ['region-buildings-7-part-filter-highlight-extrusion'],
    partFilterHighlightFillLayerIds: ['region-buildings-7-part-filter-highlight-fill'],
    partFilterHighlightLineLayerIds: ['region-buildings-7-part-filter-highlight-line'],
    hoverExtrusionLayerIds: ['region-buildings-7-hover-extrusion'],
    hoverFillLayerIds: ['region-buildings-7-hover-fill'],
    hoverLineLayerIds: ['region-buildings-7-hover-line'],
    selectedExtrusionLayerIds: ['region-buildings-7-selected-extrusion'],
    selectedFillLayerIds: ['region-buildings-7-selected-fill'],
    selectedLineLayerIds: ['region-buildings-7-selected-line']
  });

  assert.deepEqual(map.filterCalls, [
    {
      layerId: 'region-buildings-7-fill',
      filter: ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building']
    },
    {
      layerId: 'region-buildings-7-extrusion',
      filter: ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building']
    },
    {
      layerId: 'region-buildings-7-line',
      filter: ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building']
    }
  ]);
  assert.deepEqual(map.layoutCalls, [
    { layerId: 'region-buildings-7-fill', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-extrusion', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-line', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-part-fill', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-part-extrusion', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-part-line', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-filter-highlight-extrusion', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-filter-highlight-fill', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-filter-highlight-line', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-part-filter-highlight-extrusion', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-part-filter-highlight-fill', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-part-filter-highlight-line', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-hover-extrusion', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-hover-fill', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-hover-line', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-selected-extrusion', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-selected-fill', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-selected-line', name: 'visibility', value: 'visible' }
  ]);
});

test('applyBuildingPartsLayerVisibility keeps part highlight layers visible for active filters', async () => {
  const { applyBuildingPartsLayerVisibility } = await loadMapLayerUtils();
  const map = createMapStub();
  map.addLayer({ id: 'region-buildings-7-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-filter-highlight-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-filter-highlight-line', type: 'line', paint: {} });

  applyBuildingPartsLayerVisibility({
    map,
    partVisible: false,
    forceHighlightVisible: true,
    fillLayerIds: ['region-buildings-7-fill'],
    extrusionLayerIds: ['region-buildings-7-extrusion'],
    lineLayerIds: ['region-buildings-7-line'],
    partFillLayerIds: ['region-buildings-7-part-fill'],
    partLineLayerIds: ['region-buildings-7-part-line'],
    partFilterHighlightFillLayerIds: ['region-buildings-7-part-filter-highlight-fill'],
    partFilterHighlightLineLayerIds: ['region-buildings-7-part-filter-highlight-line']
  });

  assert.deepEqual(map.filterCalls, [
    {
      layerId: 'region-buildings-7-fill',
      filter: ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building']
    },
    {
      layerId: 'region-buildings-7-extrusion',
      filter: ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building']
    },
    {
      layerId: 'region-buildings-7-line',
      filter: ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building']
    }
  ]);
  assert.deepEqual(map.layoutCalls, [
    { layerId: 'region-buildings-7-fill', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-extrusion', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-line', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-part-fill', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-part-line', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-part-filter-highlight-fill', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-part-filter-highlight-line', name: 'visibility', value: 'visible' }
  ]);
});

test('applyBuildingPartsLayerVisibility switches overlays to extrusion in 3d mode', async () => {
  const { applyBuildingPartsLayerVisibility } = await loadMapLayerUtils();
  const map = createMapStub();
  map.addLayer({ id: 'region-buildings-7-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-filter-highlight-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-filter-highlight-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-filter-highlight-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-hover-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-hover-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-hover-line', type: 'line', paint: {} });
  map.addLayer({ id: 'region-buildings-7-selected-extrusion', type: 'fill-extrusion', paint: {} });
  map.addLayer({ id: 'region-buildings-7-selected-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-selected-line', type: 'line', paint: {} });

  applyBuildingPartsLayerVisibility({
    map,
    buildings3dEnabled: true,
    fillLayerIds: ['region-buildings-7-fill'],
    extrusionLayerIds: ['region-buildings-7-extrusion'],
    lineLayerIds: ['region-buildings-7-line'],
    filterHighlightExtrusionLayerIds: ['region-buildings-7-filter-highlight-extrusion'],
    filterHighlightFillLayerIds: ['region-buildings-7-filter-highlight-fill'],
    filterHighlightLineLayerIds: ['region-buildings-7-filter-highlight-line'],
    hoverExtrusionLayerIds: ['region-buildings-7-hover-extrusion'],
    hoverFillLayerIds: ['region-buildings-7-hover-fill'],
    hoverLineLayerIds: ['region-buildings-7-hover-line'],
    selectedExtrusionLayerIds: ['region-buildings-7-selected-extrusion'],
    selectedFillLayerIds: ['region-buildings-7-selected-fill'],
    selectedLineLayerIds: ['region-buildings-7-selected-line']
  });

  assert.deepEqual(map.layoutCalls, [
    { layerId: 'region-buildings-7-fill', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-extrusion', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-line', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-filter-highlight-extrusion', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-filter-highlight-fill', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-filter-highlight-line', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-hover-extrusion', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-hover-fill', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-hover-line', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-selected-extrusion', name: 'visibility', value: 'visible' },
    { layerId: 'region-buildings-7-selected-fill', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-selected-line', name: 'visibility', value: 'none' }
  ]);
});

test('applyLabelLayerVisibility hides symbol layers even when style is not reported as loaded', async () => {
  const { applyLabelLayerVisibility } = await loadMapLayerUtils();
  const map = createMapStub({ styleLoaded: false });
  map.addLayer({ id: 'waterway_label', type: 'symbol', layout: { visibility: 'visible' } });
  map.addLayer({ id: 'Food', type: 'symbol', 'source-layer': 'poi', layout: { visibility: 'none' } });
  map.addLayer({ id: 'landcover', type: 'fill', layout: { visibility: 'visible' } });
  map.addLayer({ id: 'search-results-points-layer', type: 'symbol', layout: { visibility: 'visible' } });

  applyLabelLayerVisibility(map, false);

  assert.deepEqual(map.layoutCalls, [{ layerId: 'waterway_label', name: 'visibility', value: 'none' }]);
  assert.equal(map.layers.get('waterway_label').layout.visibility, 'none');
  assert.equal(map.layers.get('Food').layout.visibility, 'none');
  assert.equal(map.layers.get('landcover').layout.visibility, 'visible');
  assert.equal(map.layers.get('search-results-points-layer').layout.visibility, 'visible');
});

test('applyLabelLayerVisibility does not force hidden MapTiler POI layers visible again', async () => {
  const { applyLabelLayerVisibility } = await loadMapLayerUtils();
  const map = createMapStub();
  map.addLayer({ id: 'Food', type: 'symbol', 'source-layer': 'poi', layout: { visibility: 'none' } });
  map.addLayer({
    id: 'Road labels',
    type: 'symbol',
    'source-layer': 'transportation_name',
    layout: { visibility: 'none' }
  });

  applyLabelLayerVisibility(map, true);

  assert.deepEqual(map.layoutCalls, [{ layerId: 'Road labels', name: 'visibility', value: 'visible' }]);
  assert.equal(map.layers.get('Food').layout.visibility, 'none');
  assert.equal(map.layers.get('Road labels').layout.visibility, 'visible');
});

test('applyLabelLayerVisibility does not force hidden Protomaps POI layers visible again', async () => {
  const { applyLabelLayerVisibility } = await loadMapLayerUtils();
  const map = createMapStub();
  map.addLayer({ id: 'pois', type: 'symbol', 'source-layer': 'pois', layout: { visibility: 'none' } });
  map.addLayer({ id: 'places', type: 'symbol', 'source-layer': 'place', layout: { visibility: 'none' } });

  applyLabelLayerVisibility(map, true);

  assert.deepEqual(map.layoutCalls, [{ layerId: 'places', name: 'visibility', value: 'visible' }]);
  assert.equal(map.layers.get('pois').layout.visibility, 'none');
  assert.equal(map.layers.get('places').layout.visibility, 'visible');
});

test('applyLabelLayerVisibility does not force hidden ferry labels visible again', async () => {
  const { applyLabelLayerVisibility } = await loadMapLayerUtils();
  const map = createMapStub();
  map.addLayer({
    id: 'Ferry',
    type: 'symbol',
    'source-layer': 'transportation_name',
    filter: ['==', 'class', 'ferry'],
    layout: { visibility: 'none' }
  });
  map.addLayer({
    id: 'Road labels',
    type: 'symbol',
    'source-layer': 'transportation_name',
    filter: ['all', ['!in', 'class', 'ferry', 'service']],
    layout: { visibility: 'none' }
  });

  applyLabelLayerVisibility(map, true);

  assert.deepEqual(map.layoutCalls, [{ layerId: 'Road labels', name: 'visibility', value: 'visible' }]);
  assert.equal(map.layers.get('Ferry').layout.visibility, 'none');
  assert.equal(map.layers.get('Road labels').layout.visibility, 'visible');
});

test('switching basemaps preserves live regional and Overpass building sources and their layers', async () => {
  const { preserveBuildingLayers } = await loadMapLayerUtils();
  const regional = { type: 'vector', url: 'pmtiles://example' };
  const overpass = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
  const walls = { id: 'walls', source: 'region-buildings-2' };
  const parts = { id: 'parts', source: 'overpass-buildings-source' };
  const previous = {
    sources: { old: {}, 'region-buildings-2': regional, 'overpass-buildings-source': overpass },
    layers: [{ id: 'old', source: 'old' }, walls, parts]
  };
  const next = { sources: { base: {} }, layers: [{ id: 'base', source: 'base' }] };
  const style = preserveBuildingLayers(previous, next);
  assert.equal(style.sources['region-buildings-2'], regional);
  assert.equal(style.sources['overpass-buildings-source'], overpass);
  assert.equal(style.sources.old, undefined);
  assert.deepEqual(style.layers, [next.layers[0], walls, parts]);
  assert.equal(preserveBuildingLayers(undefined, next), next);
});

test('3D walls and roofs cover basemap labels across source and mode changes', async () => {
  const { syncBaseLabelLayerOrder } = await loadMapLayerUtils();
  for (const sources of [
    ['overpass-buildings-source', 'region-buildings-7'],
    ['region-buildings-7', 'region-buildings-3']
  ]) {
    const map = createMapStub();
    const options = { buildings3dEnabled: true, activeRegions: [{ id: 3 }, { id: 7 }] };
    map.addLayer({ id: 'waterway_label', type: 'symbol' });
    for (const source of sources) {
      map.addLayer({ id: source + '-extrusion', type: 'fill-extrusion' });
      map.addLayer({ id: source + '-fill', type: 'fill' });
      map.addLayer({ id: source + '-part-extrusion', type: 'fill-extrusion' });
      map.addLayer({ id: source + '-roofs', type: 'custom' });
    }
    map.addLayer({ id: 'road_label', type: 'symbol' });
    map.addLayer({ id: 'filter-fallback-points-abc-counts', type: 'symbol' });
    map.addLayer({ id: 'search-results-clusters-count-layer', type: 'symbol' });
    syncBaseLabelLayerOrder(map, options);
    const ordered = Array.from(map.layers.keys());
    assert.deepEqual(ordered.slice(0, 3), ['waterway_label', 'road_label', sources[0] + '-extrusion']);
    assert.deepEqual(ordered.slice(-2), ['filter-fallback-points-abc-counts', 'search-results-clusters-count-layer']);
    syncBaseLabelLayerOrder(map, options);
    assert.equal(map.moveCalls.length, 1);
    syncBaseLabelLayerOrder(map, { ...options, buildings3dEnabled: false });
    assert.deepEqual(Array.from(map.layers.keys()).slice(-3), [
      'waterway_label', 'road_label', 'search-results-clusters-count-layer'
    ]);
    syncBaseLabelLayerOrder(map, options);
    assert.deepEqual(Array.from(map.layers.keys()), ordered);
  }
});

test('syncBaseLabelLayerOrder keeps 2D labels above building layers but below search results', async () => {
  const { syncBaseLabelLayerOrder } = await loadMapLayerUtils();
  const map = createMapStub();

  map.addLayer({ id: 'building', type: 'fill', paint: {} });
  map.addLayer({ id: 'waterway_label', type: 'symbol', paint: {} });
  map.addLayer({ id: 'city_label', type: 'symbol', paint: {} });
  map.addLayer({ id: 'region-buildings-7-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'overpass-buildings-source-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'search-results-clusters-layer', type: 'circle', paint: {} });
  map.addLayer({ id: 'search-results-clusters-count-layer', type: 'symbol', paint: {} });
  map.addLayer({ id: 'search-results-points-layer', type: 'circle', paint: {} });

  syncBaseLabelLayerOrder(map);

  assert.deepEqual(Array.from(map.layers.keys()), [
    'building',
    'region-buildings-7-fill',
    'overpass-buildings-source-fill',
    'waterway_label',
    'city_label',
    'search-results-clusters-layer',
    'search-results-clusters-count-layer',
    'search-results-points-layer'
  ]);
  assert.deepEqual(map.moveCalls, [
    { layerId: 'waterway_label', beforeId: 'search-results-clusters-layer' },
    { layerId: 'city_label', beforeId: 'search-results-clusters-layer' }
  ]);
});

test('applyBuildingPartsLayerVisibility still applies part visibility before style loaded flag flips true', async () => {
  const { applyBuildingPartsLayerVisibility } = await loadMapLayerUtils();
  const map = createMapStub({ styleLoaded: false });
  map.addLayer({ id: 'region-buildings-7-part-fill', type: 'fill', paint: {} });
  map.addLayer({ id: 'region-buildings-7-part-line', type: 'line', paint: {} });

  applyBuildingPartsLayerVisibility({
    map,
    partVisible: false,
    partFillLayerIds: ['region-buildings-7-part-fill'],
    partLineLayerIds: ['region-buildings-7-part-line']
  });

  assert.deepEqual(map.layoutCalls, [
    { layerId: 'region-buildings-7-part-fill', name: 'visibility', value: 'none' },
    { layerId: 'region-buildings-7-part-line', name: 'visibility', value: 'none' }
  ]);
  assert.equal(map.layers.get('region-buildings-7-part-fill').layout.visibility, 'none');
  assert.equal(map.layers.get('region-buildings-7-part-line').layout.visibility, 'none');
});
