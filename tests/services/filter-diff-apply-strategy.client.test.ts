const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

let importCounter = 0;

async function loadFilterDiffApplyStrategy() {
  const modulePath = path.join(
    process.cwd(),
    'frontend',
    'src',
    'lib',
    'services',
    'map',
    'filter-diff-apply-strategy.ts'
  );
  return import(`${pathToFileURL(modulePath).href}?v=${(importCounter += 1)}`);
}

function osmKeyFromEncodedId(featureId) {
  const numericFeatureId = Number(featureId);
  if (!Number.isInteger(numericFeatureId) || numericFeatureId < 0) return '';
  return `${numericFeatureId % 2 === 1 ? 'relation' : 'way'}/${Math.trunc(numericFeatureId / 2)}`;
}

function createMapStub() {
  const filters = new Map();
  const paintCalls = [];

  return {
    filters,
    paintCalls,
    getLayer() {
      return { id: 'stub-layer' };
    },
    setFilter(layerId, expr) {
      filters.set(layerId, expr);
    },
    setPaintProperty(layerId, name, value) {
      paintCalls.push({ layerId, name, value });
    }
  };
}

function createMarkerMapStub() {
  const sources = new Map();
  const layers = new Map();
  const addedLayers = [];
  const removedLayers = [];
  const removedSources = [];

  return {
    sources,
    layers,
    addedLayers,
    removedLayers,
    removedSources,
    getLayer(layerId) {
      return layers.get(layerId) || null;
    },
    addSource(sourceId, source) {
      const storedSource = {
        ...source,
        setData(data) {
          this.data = data;
        }
      };
      if (source?.data) {
        storedSource.data = source.data;
      }
      sources.set(sourceId, storedSource);
    },
    removeSource(sourceId) {
      removedSources.push(sourceId);
      sources.delete(sourceId);
    },
    addLayer(layer, beforeId) {
      layers.set(layer.id, {
        ...layer,
        beforeId
      });
      addedLayers.push({
        id: layer.id,
        beforeId
      });
    },
    removeLayer(layerId) {
      removedLayers.push(layerId);
      layers.delete(layerId);
    },
    setFilter(layerId, expr) {
      const layer = layers.get(layerId);
      if (layer) {
        layer.filter = expr;
      }
    },
    setPaintProperty(layerId, name, value) {
      const layer = layers.get(layerId);
      if (layer) {
        layer.paint = layer.paint || {};
        layer.paint[name] = value;
      }
    },
    setLayoutProperty(layerId, name, value) {
      const layer = layers.get(layerId);
      if (layer) {
        layer.layout = layer.layout || {};
        layer.layout[name] = value;
      }
    },
    getSource(sourceId) {
      return sources.get(sourceId) || null;
    }
  };
}

test('createFilterDiffApplyStrategy filters building parts separately and hides them from highlight overlay', async () => {
  const { createFilterDiffApplyStrategy } = await loadFilterDiffApplyStrategy();
  const map = createMapStub();
  const strategy = createFilterDiffApplyStrategy({
    resolveMap: () => map,
    resolveLayerIds: () => ({
      buildingFillLayerIds: ['building-fill'],
      buildingLineLayerIds: ['building-line'],
      buildingPartFillLayerIds: ['part-fill'],
      buildingPartLineLayerIds: ['part-line'],
      filterHighlightExtrusionLayerIds: ['highlight-extrusion'],
      filterHighlightFillLayerIds: ['highlight-fill'],
      filterHighlightLineLayerIds: ['highlight-line'],
      buildingPartFilterHighlightExtrusionLayerIds: ['part-highlight-extrusion'],
      buildingPartFilterHighlightFillLayerIds: ['part-highlight-fill'],
      buildingPartFilterHighlightLineLayerIds: ['part-highlight-line']
    }),
    getBuildingPartsVisible: () => false,
    getLatestFilterToken: () => 1,
    patchState: () => {},
    debugFilterLog: () => {},
    recordFilterTelemetry: () => {},
    updateFilterRuntimeStatus: () => {},
    updateFilterDebugHook: () => {},
    getCurrentPhase: () => 'apply',
    highlightMode: 'layer'
  });

  await strategy.applyFilteredFeaturePaintGroups([{ color: '#ff0000', ids: [202] }], 1, {
    matchedFeatureIds: [202],
    buildingPartsVisible: false
  });

  assert.equal(map.filters.has('building-fill'), false);
  assert.equal(map.filters.has('building-line'), false);
  assert.deepEqual(map.filters.get('part-fill'), [
    'all',
    ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_part'],
    ['match', ['get', 'osm_key'], [osmKeyFromEncodedId(202)], true, false]
  ]);
  assert.deepEqual(map.filters.get('highlight-fill'), [
    'all',
    ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building'],
    ['match', ['get', 'osm_key'], [osmKeyFromEncodedId(202)], true, false]
  ]);
  assert.deepEqual(map.filters.get('highlight-extrusion'), [
    'all',
    ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building'],
    ['match', ['get', 'osm_key'], [osmKeyFromEncodedId(202)], true, false]
  ]);
  assert.deepEqual(map.filters.get('part-highlight-fill'), [
    'all',
    ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_part'],
    ['match', ['get', 'osm_key'], [osmKeyFromEncodedId(202)], true, false]
  ]);
  assert.deepEqual(map.filters.get('part-highlight-extrusion'), [
    'all',
    ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_part'],
    ['match', ['get', 'osm_key'], [osmKeyFromEncodedId(202)], true, false]
  ]);
});

test('createFilterDiffApplyStrategy keeps building remainder geometry in the base highlight when parts are visible', async () => {
  const { createFilterDiffApplyStrategy } = await loadFilterDiffApplyStrategy();
  const map = createMapStub();
  const strategy = createFilterDiffApplyStrategy({
    resolveMap: () => map,
    resolveLayerIds: () => ({
      buildingFillLayerIds: ['building-fill'],
      buildingLineLayerIds: ['building-line'],
      buildingPartFillLayerIds: ['part-fill'],
      buildingPartLineLayerIds: ['part-line'],
      filterHighlightExtrusionLayerIds: ['highlight-extrusion'],
      filterHighlightFillLayerIds: ['highlight-fill'],
      filterHighlightLineLayerIds: ['highlight-line'],
      buildingPartFilterHighlightExtrusionLayerIds: ['part-highlight-extrusion'],
      buildingPartFilterHighlightFillLayerIds: ['part-highlight-fill'],
      buildingPartFilterHighlightLineLayerIds: ['part-highlight-line']
    }),
    getBuildingPartsVisible: () => true,
    getLatestFilterToken: () => 1,
    patchState: () => {},
    debugFilterLog: () => {},
    recordFilterTelemetry: () => {},
    updateFilterRuntimeStatus: () => {},
    updateFilterDebugHook: () => {},
    getCurrentPhase: () => 'apply',
    highlightMode: 'layer'
  });

  await strategy.applyFilteredFeaturePaintGroups([{ color: '#00ff00', ids: [303] }], 1, {
    matchedFeatureIds: [303],
    buildingPartsVisible: true
  });

  assert.deepEqual(map.filters.get('highlight-fill'), [
    'all',
    [
      'any',
      ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_remainder'],
      [
        'all',
        ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building'],
        ['!=', ['coalesce', ['to-number', ['get', 'render_hide_base_when_parts']], 0], 1]
      ]
    ],
    ['match', ['get', 'osm_key'], [osmKeyFromEncodedId(303)], true, false]
  ]);
  assert.deepEqual(map.filters.get('highlight-extrusion'), [
    'all',
    [
      'any',
      ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building_remainder'],
      [
        'all',
        ['==', ['coalesce', ['get', 'feature_kind'], 'building'], 'building'],
        ['!=', ['coalesce', ['to-number', ['get', 'render_hide_base_when_parts']], 0], 1]
      ]
    ],
    ['match', ['get', 'osm_key'], [osmKeyFromEncodedId(303)], true, false]
  ]);
});

test('createFilterDiffApplyStrategy renders clustered fallback markers below zoom 13', async () => {
  const { createFilterDiffApplyStrategy } = await loadFilterDiffApplyStrategy();
  const map = createMarkerMapStub();
  const strategy = createFilterDiffApplyStrategy({
    resolveMap: () => map,
    resolveLayerIds: () => ({
      buildingFillLayerIds: [],
      buildingLineLayerIds: [],
      buildingPartFillLayerIds: [],
      buildingPartLineLayerIds: [],
      filterHighlightFillLayerIds: ['highlight-fill'],
      filterHighlightLineLayerIds: ['highlight-line'],
      buildingPartFilterHighlightFillLayerIds: [],
      buildingPartFilterHighlightLineLayerIds: []
    }),
    getBuildingPartsVisible: () => true,
    getLatestFilterToken: () => 1,
    patchState: () => {},
    debugFilterLog: () => {},
    recordFilterTelemetry: () => {},
    updateFilterRuntimeStatus: () => {},
    updateFilterDebugHook: () => {},
    getCurrentPhase: () => 'apply',
    highlightMode: 'layer'
  });

  await strategy.applyFilteredFeaturePaintGroups(
    [
      {
        color: '#ff0000',
        ids: [202],
        points: [{ id: 202, lon: 37.62, lat: 55.76, count: 4, osmKey: 'way/101' }]
      }
    ],
    1,
    {
      matchedFeatureIds: [202],
      matchedCount: 4,
      renderMode: 'markers'
    }
  );

  assert.ok(map.sources.has('filter-fallback-points-ff0000'));
  assert.deepEqual(
    map.addedLayers.map((entry) => entry.id),
    [
      'filter-fallback-points-ff0000-clusters',
      'filter-fallback-points-ff0000-counts',
      'filter-fallback-points-ff0000-points'
    ]
  );
  assert.equal(map.getSource('filter-fallback-points-ff0000').data.features.length, 1);
  assert.equal(map.getSource('filter-fallback-points-ff0000').data.features[0].properties.filter_color, '#ff0000');
  assert.equal(map.getSource('filter-fallback-points-ff0000').data.features[0].properties.match_count, 4);
});

test('list colors win for shared footprints and roofs without replacing OSM matches', async () => {
  const { createFilterDiffApplyStrategy } = await loadFilterDiffApplyStrategy();
  const { roofPalette } = await import(pathToFileURL(path.resolve('frontend/src/lib/services/map/building-roofs.ts')).href);
  const map = createMapStub();
  const strategy = createFilterDiffApplyStrategy({
    resolveMap: () => map,
    resolveLayerIds: () => ({
      filterHighlightExtrusionLayerIds: ['walls'],
      filterHighlightFillLayerIds: ['fill'],
      filterHighlightLineLayerIds: ['line']
    })
  });
  const color = (layer) => map.paintCalls.filter(call => call.layerId === layer && call.name.endsWith('color')).at(-1).value;
  const list = [{ color: '#ffc833', ids: [202] }, { color: '#95a5ff', ids: [203] }];
  const osm = [{ color: '#ff0000', ids: [202, 404] }];
  strategy.setCollectionHighlights(list);
  await strategy.applyFilteredFeaturePaintGroups(osm, 1);
  const expected = ['match', ['get', 'osm_key'], ['way/101'], '#ffc833', ['relation/101'], '#95a5ff', ['way/202'], '#ff0000', 'transparent'];
  for (const layer of ['walls', 'fill', 'line']) assert.deepEqual(color(layer), expected);
  assert.deepEqual(roofPalette(map).filter, expected);
  assert.equal(strategy.getFilteredFeatureCount(), 2);
  strategy.setCollectionHighlights([]);
  assert.equal(color('fill'), '#ff0000');
  strategy.setCollectionHighlights(list.slice(1));
  strategy.clearFilteredHighlight();
  assert.equal(strategy.getFilteredFeatureCount(), 0);
  assert.equal(color('walls'), '#95a5ff');
  assert.ok(JSON.stringify(roofPalette(map).filter).includes('relation/101'));
  strategy.setCollectionHighlights([]);
  assert.equal(color('fill'), 'transparent');
  assert.equal(roofPalette(map).filter, null);
});

test('roof colors follow floor preview, winning filter groups and clear without mutating baked colors', async () => {
  const { createFilterDiffApplyStrategy } = await loadFilterDiffApplyStrategy();
  const loadMapModule = (file) => import(pathToFileURL(path.resolve('frontend/src/lib/services/map', file)).href);
  const { roofPalette, setRoofTheme, registerRoofMaterial } = await loadMapModule('building-roofs.ts');
  const { paintRoofBatch } = await loadMapModule('hipped-roofs.ts');
  const map = createMapStub();
  const strategy = createFilterDiffApplyStrategy({
    resolveMap: () => map,
    resolveLayerIds: () => ({
      filterHighlightExtrusionLayerIds: ['walls'],
      buildingPartFilterHighlightExtrusionLayerIds: ['parts']
    })
  });
  const state = roofPalette(map);
  const material = { color: { set() {} }, vertexColors: false };
  setRoofTheme(map, '#000000', false);
  const dispose = registerRoofMaterial(map, material);
  assert.equal(material.vertexColors, false);

  const batch = [202, 405, 606].map((id, i) => ({
    footprint: { id, properties: {
      osm_key: osmKeyFromEncodedId(id), filter_schema: 1, filter_levels: String(i + 1),
      feature_kind: i === 1 ? 'building_part' : 'building'
    } },
    built: { mesh: { colors: [0, 0, 1, 1, 1, 0] } }
  }));
  const attribute = { array: new Float32Array(18) };
  function render() {
    paintRoofBatch(attribute, batch, state.filter, state.fill);
    return [...attribute.array];
  }
  const red = [1, 0, 0, 1, 0, 0];
  const green = [0, 1, 0, 0, 1, 0];
  const neutral = [0, 0, 0, 0, 0, 0];
  assert.ok(strategy.applyProvisionalFloorHighlight({
    requestSpecs: [{ kind: 'layer', id: 'one', color: '#ff0000', priority: 1,
      rules: [{ key: 'building:levels', op: 'equals', value: '1' }] }]
  }));
  assert.equal(material.vertexColors, true);
  assert.deepEqual(render(), [...red, ...neutral, ...neutral]);
  await strategy.applyFilteredFeaturePaintGroups([{ color: '#00ff00', ids: [405] }], 1);
  assert.deepEqual(render(), [...neutral, ...green, ...neutral]);
  await strategy.applyFilteredFeaturePaintGroups([
    { color: '#ff0000', ids: [202] }, { color: '#00ff00', ids: [405, 202] }
  ], 2);
  strategy.reapplyFilteredHighlight();
  assert.deepEqual(render(), [...red, ...green, ...neutral]);

  strategy.clearFilteredHighlight();
  assert.equal(state.filter, null);
  assert.equal(material.vertexColors, false);
  setRoofTheme(map, '#64748b', true);
  assert.equal(material.vertexColors, true);
  assert.deepEqual(render(), Array(3).fill([0, 0, 1, 1, 1, 0]).flat());
  dispose();
});
