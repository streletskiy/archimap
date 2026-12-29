const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

let controllerImportCounter = 0;

async function loadSelectionUtils() {
  const modulePath = path.join(process.cwd(), 'frontend', 'src', 'lib', 'components', 'map', 'selection-utils.ts');
  return import(pathToFileURL(modulePath).href);
}

async function loadModule(modulePath) {
  return import(pathToFileURL(path.join(process.cwd(), modulePath)).href);
}

async function loadMapSelectionController() {
  const modulePath = path.join(
    process.cwd(),
    'frontend',
    'src',
    'lib',
    'components',
    'map',
    'map-selection-controller.ts'
  );
  return import(`${pathToFileURL(modulePath).href}?v=${(controllerImportCounter += 1)}`);
}

function osmKey(osmType, osmId) {
  return `${osmType}/${osmId}`;
}

test('getFeatureIdentity resolves osm_key first', async () => {
  const { getFeatureIdentity } = await loadSelectionUtils();
  const identity = getFeatureIdentity({
    id: 999,
    properties: {
      osm_key: 'way/321',
      osm_type: 'relation',
      osm_id: 777
    }
  });
  assert.deepEqual(identity, { osmType: 'way', osmId: 321 });
});

test('getFeatureIdentity falls back to encoded feature id', async () => {
  const { getFeatureIdentity, encodeOsmFeatureId } = await loadSelectionUtils();
  const identity = getFeatureIdentity({
    id: encodeOsmFeatureId('relation', 42),
    properties: {}
  });
  assert.deepEqual(identity, { osmType: 'relation', osmId: 42 });
});

test('getFeatureIdentity infers relation for multipolygon with osm_id', async () => {
  const { getFeatureIdentity } = await loadSelectionUtils();
  const identity = getFeatureIdentity({
    properties: {
      osm_id: 777
    },
    geometry: {
      type: 'MultiPolygon'
    }
  });
  assert.deepEqual(identity, { osmType: 'relation', osmId: 777 });
});

test('getSelectionFilter is deterministic for same building and switches for different buildings', async () => {
  const { getSelectionFilter } = await loadSelectionUtils();

  const first = getSelectionFilter(null, { osmType: 'way', osmId: 10 });
  const firstAgain = getSelectionFilter(null, { osmType: 'way', osmId: 10 });
  const second = getSelectionFilter(null, { osmType: 'way', osmId: 11 });

  assert.deepEqual(first, firstAgain);
  assert.notDeepEqual(first, second);
});

test('getSelectionFilter supports multiple selected buildings', async () => {
  const { getSelectionFilter } = await loadSelectionUtils();

  const filter = getSelectionFilter(null, [
    { osmType: 'way', osmId: 10 },
    { osmType: 'relation', osmId: 11 }
  ]);

  assert.deepEqual(filter, [
    'any',
    ['==', ['get', 'osm_key'], osmKey('way', 10)],
    ['==', ['get', 'osm_key'], osmKey('relation', 11)]
  ]);
});

test('getVisibleSelectionFilter respects visible base and part geometry when building parts are shown', async () => {
  const { getVisibleSelectionFilter } = await loadSelectionUtils();

  assert.deepEqual(
    getVisibleSelectionFilter(
      null,
      { osmType: 'way', osmId: 10 },
      {
        showBuildingParts: true
      }
    ),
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
      ['==', ['get', 'osm_key'], osmKey('way', 10)]
    ]
  );
});

test('hover and click prefer the topmost fill under the pointer over an adjacent outline', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const outline = { layer: { id: 'region-buildings-7-line', type: 'line' }, properties: { osm_key: 'way/11' } };
  const part = {
    layer: { id: 'region-buildings-7-part-fill', type: 'fill' },
    properties: { osm_key: 'way/42', feature_kind: 'building_part' }
  };
  const behind = { layer: { id: 'region-buildings-7-fill', type: 'fill' }, properties: { osm_key: 'way/99' } };
  const filters = [];
  const dispatches = [];
  const canvas = { style: { cursor: '' } };
  let queries = 0;
  const map = {
    getLayer: (id) => ({ id }),
    getCanvas: () => canvas,
    queryRenderedFeatures(geometry, { layers }) {
      queries += 1;
      assert.deepEqual(geometry, [15.25, 20.5]);
      assert.ok(layers.includes(part.layer.id));
      return [outline, part, behind];
    },
    setFilter(layer, filter) {
      if (layer === 'region-buildings-7-hover-fill') filters.push(filter);
    }
  };
  const controller = createMapSelectionController({
    getMap: () => map,
    getActiveRegions: () => [{ id: 7 }],
    dispatchBuildingClick: (payload) => dispatches.push(payload)
  });
  const event = { point: { x: 15.25, y: 20.5 } };
  controller.handleMapPointerMove(event);
  controller.handleMapBuildingClick(event);

  assert.equal(queries, 2);
  assert.equal(canvas.style.cursor, 'pointer');
  assert.deepEqual(filters, [['==', ['get', 'osm_key'], 'way/42']]);
  assert.equal(dispatches.length, 1);
  assert.equal(dispatches[0].feature, part);
  assert.equal(dispatches[0].featureKind, 'building_part');
});

test('only a search marker or cluster at the pointer takes precedence over buildings', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const searchLayers = ['search-results-points-layer', 'search-results-clusters-layer'];
  const canvas = { style: { cursor: '' } };
  const hoverFilters = [];
  const dispatches = [];
  const map = {
    getLayer: (id) => ({ id }),
    getCanvas: () => canvas,
    queryRenderedFeatures(geometry, { layers }) {
      assert.ok(searchLayers.every((id) => layers.includes(id)));
      const [x, y] = geometry;
      assert.equal(y, 10);
      const building = {
        layer: { id: 'overpass-buildings-source-line', type: 'line' },
        properties: { osm_key: 'way/13' }
      };
      return x === 0 ? [building] : [building, { layer: { id: searchLayers[x - 1] } }];
    },
    setFilter(layer, filter) {
      if (layer === 'overpass-buildings-source-hover-line') hoverFilters.push(filter);
    }
  };
  const controller = createMapSelectionController({
    getMap: () => map,
    dispatchBuildingClick: (payload) => dispatches.push(payload)
  });
  for (const x of [0, 1, 2]) {
    const event = { point: { x, y: 10 } };
    controller.handleMapPointerMove(event);
    controller.handleMapBuildingClick(event);
    assert.equal(canvas.style.cursor, 'pointer');
  }
  assert.deepEqual(dispatches.map((item) => item.osmId), [13]);
  assert.deepEqual(hoverFilters, [['==', ['get', 'osm_key'], 'way/13'], ['==', ['id'], -1]]);
});

test('createMapSelectionController queries part layers in the buffered building hit test', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const queriedCalls = [];
  const dispatches = [];
  const map = {
    getLayer(layerId) {
      return { id: layerId };
    },
    queryRenderedFeatures(geometry, options: { layers?: string[] } = {}) {
      queriedCalls.push({
        geometry,
        layers: [...(options.layers || [])]
      });
      if (typeof geometry[0] === 'number') {
        return [];
      }
      return [
        {
          id: 248,
          layer: { id: 'region-buildings-7-part-fill' },
          properties: {
            osm_type: 'way',
            osm_id: 42
          }
        }
      ];
    },
    setFilter() {},
    setLayoutProperty() {},
    on() {},
    off() {},
    once() {},
    easeTo() {}
  };

  const controller = createMapSelectionController({
    getMap: () => map,
    getActiveRegions: () => [{ id: 7 }],
    recordDebugSetFilter: () => {},
    debugSelectionLog: () => {},
    dispatchBuildingClick: (payload) => dispatches.push(payload)
  });

  controller.handleMapBuildingClick({
    originalEvent: { timeStamp: 1234 },
    point: { x: 15, y: 20 },
    lngLat: { lng: 37.5, lat: 55.7 }
  });

  assert.equal(queriedCalls.length, 2);
  assert.deepEqual(queriedCalls[0].geometry, [15, 20]);
  assert.deepEqual(queriedCalls[1].geometry, [
    [11, 16],
    [19, 24]
  ]);
  assert.ok(queriedCalls[1].layers.includes('region-buildings-7-part-fill'));
  assert.ok(queriedCalls[1].layers.includes('region-buildings-7-part-line'));
  assert.ok(!queriedCalls[1].layers.some((id) => id.startsWith('search-results-')));
  assert.equal(dispatches.length, 1);
  assert.equal(dispatches[0].osmType, 'way');
  assert.equal(dispatches[0].osmId, 42);
  assert.equal(dispatches[0].feature.layer.id, 'region-buildings-7-part-fill');
});

test('createMapSelectionController applies hover filters and cursor for buffered building hover', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const filters = [];
  const queriedCalls = [];
  const canvas = { style: { cursor: '' } };
  const map = {
    getLayer(layerId) {
      return { id: layerId };
    },
    getCanvas() {
      return canvas;
    },
    queryRenderedFeatures(geometry, options: { layers?: string[] } = {}) {
      queriedCalls.push({
        geometry,
        layers: [...(options.layers || [])]
      });
      if (typeof geometry[0] === 'number') {
        return [];
      }
      return [
        {
          id: 248,
          layer: { id: 'region-buildings-7-line' },
          properties: {
            osm_type: 'way',
            osm_id: 42
          }
        }
      ];
    },
    setFilter(layerId, filter) {
      filters.push({ layerId, filter });
    },
    setLayoutProperty() {},
    on() {},
    off() {},
    once() {},
    easeTo() {},
    isStyleLoaded() {
      return true;
    }
  };

  const controller = createMapSelectionController({
    getMap: () => map,
    getActiveRegions: () => [{ id: 7 }],
    recordDebugSetFilter: () => {},
    debugSelectionLog: () => {}
  });
  const hitKey = osmKey('way', 42);

  controller.handleMapPointerMove({
    point: { x: 30, y: 40 }
  });

  assert.equal(queriedCalls.length, 2);
  assert.deepEqual(queriedCalls[0].geometry, [30, 40]);
  assert.deepEqual(queriedCalls[1].geometry, [
    [26, 36],
    [34, 44]
  ]);
  assert.equal(canvas.style.cursor, 'pointer');
  assert.deepEqual(filters, [
    {
      layerId: 'region-buildings-7-hover-extrusion',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'overpass-buildings-source-hover-extrusion',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'region-buildings-7-hover-fill',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'overpass-buildings-source-hover-fill',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'region-buildings-7-hover-line',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'overpass-buildings-source-hover-line',
      filter: ['==', ['get', 'osm_key'], hitKey]
    }
  ]);

  filters.length = 0;
  controller.refreshHoverFromLastPointer();

  assert.equal(canvas.style.cursor, 'pointer');
  assert.deepEqual(filters, [
    {
      layerId: 'region-buildings-7-hover-extrusion',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'overpass-buildings-source-hover-extrusion',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'region-buildings-7-hover-fill',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'overpass-buildings-source-hover-fill',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'region-buildings-7-hover-line',
      filter: ['==', ['get', 'osm_key'], hitKey]
    },
    {
      layerId: 'overpass-buildings-source-hover-line',
      filter: ['==', ['get', 'osm_key'], hitKey]
    }
  ]);
});

test('createMapSelectionController queries only extrusion layers in 3d mode', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const queriedCalls = [];
  const dispatches = [];
  const map = {
    getLayer(layerId) {
      return { id: layerId };
    },
    queryRenderedFeatures(geometry, options: { layers?: string[] } = {}) {
      queriedCalls.push({
        geometry,
        layers: [...(options.layers || [])]
      });
      return [
        {
          id: 248,
          layer: { id: 'region-buildings-7-part-extrusion', type: 'fill-extrusion' },
          properties: {
            osm_type: 'way',
            osm_id: 42
          }
        },
        { layer: { id: 'region-buildings-7-extrusion', type: 'fill-extrusion' }, properties: { osm_key: 'way/7' } }
      ];
    },
    setFilter() {},
    setLayoutProperty() {},
    on() {},
    off() {},
    once() {},
    easeTo() {}
  };

  const controller = createMapSelectionController({
    getMap: () => map,
    getActiveRegions: () => [{ id: 7 }],
    getBuildings3dEnabled: () => true,
    recordDebugSetFilter: () => {},
    debugSelectionLog: () => {},
    dispatchBuildingClick: (payload) => dispatches.push(payload)
  });

  controller.handleMapBuildingClick({
    originalEvent: { timeStamp: 1235 },
    point: { x: 15, y: 20 },
    lngLat: { lng: 37.5, lat: 55.7 }
  });

  assert.equal(queriedCalls.length, 1);
  assert.deepEqual(queriedCalls[0].geometry, [15, 20]);
  assert.deepEqual(queriedCalls[0].layers, [
    'search-results-clusters-layer',
    'search-results-points-layer',
    'region-buildings-7-extrusion',
    'overpass-buildings-source-extrusion',
    'region-buildings-7-part-extrusion',
    'overpass-buildings-source-part-extrusion'
  ]);
  assert.equal(dispatches[0].feature.layer.id, 'region-buildings-7-part-extrusion');
});

test('createMapSelectionController keeps hidden parent contours out of hover filters when parts are visible', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const filters = [];
  const canvas = { style: { cursor: '' } };
  const map = {
    getLayer(layerId) {
      return { id: layerId };
    },
    getCanvas() {
      return canvas;
    },
    queryRenderedFeatures(geometry, options: { layers?: string[] } = {}) {
      if ((options.layers || []).length === 2) {
        return [];
      }
      return [
        {
          id: 84,
          layer: { id: 'region-buildings-7-line' },
          properties: {
            osm_type: 'way',
            osm_id: 42,
            feature_kind: 'building_remainder'
          }
        }
      ];
    },
    setFilter(layerId, filter) {
      filters.push({ layerId, filter });
    },
    setLayoutProperty() {},
    on() {},
    off() {},
    once() {},
    easeTo() {},
    isStyleLoaded() {
      return true;
    }
  };

  const controller = createMapSelectionController({
    getMap: () => map,
    getActiveRegions: () => [{ id: 7 }],
    getBuildingPartsVisible: () => true,
    recordDebugSetFilter: () => {},
    debugSelectionLog: () => {}
  });
  const hitKey = osmKey('way', 42);

  controller.handleMapPointerMove({
    point: { x: 30, y: 40 }
  });

  assert.equal(canvas.style.cursor, 'pointer');
  assert.deepEqual(filters, [
    {
      layerId: 'region-buildings-7-hover-extrusion',
      filter: [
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
        ['==', ['get', 'osm_key'], hitKey]
      ]
    },
    {
      layerId: 'overpass-buildings-source-hover-extrusion',
      filter: [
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
        ['==', ['get', 'osm_key'], hitKey]
      ]
    },
    {
      layerId: 'region-buildings-7-hover-fill',
      filter: [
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
        ['==', ['get', 'osm_key'], hitKey]
      ]
    },
    {
      layerId: 'overpass-buildings-source-hover-fill',
      filter: [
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
        ['==', ['get', 'osm_key'], hitKey]
      ]
    },
    {
      layerId: 'region-buildings-7-hover-line',
      filter: [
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
        ['==', ['get', 'osm_key'], hitKey]
      ]
    },
    {
      layerId: 'overpass-buildings-source-hover-line',
      filter: [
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
        ['==', ['get', 'osm_key'], hitKey]
      ]
    }
  ]);
});

test('createMapSelectionController ignores missing overpass layers during hover hit-testing', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const queriedCalls = [];
  const canvas = { style: { cursor: '' } };
  const map = {
    getLayer(layerId) {
      if (String(layerId || '').startsWith('overpass-buildings-source-')) return null;
      if (String(layerId || '').startsWith('search-results-')) return null;
      return { id: layerId };
    },
    getCanvas() {
      return canvas;
    },
    queryRenderedFeatures(geometry, options: { layers?: string[] } = {}) {
      queriedCalls.push({
        geometry,
        layers: [...(options.layers || [])]
      });
      return [];
    },
    setFilter() {},
    setLayoutProperty() {},
    on() {},
    off() {},
    once() {},
    easeTo() {},
    isStyleLoaded() {
      return true;
    }
  };

  const controller = createMapSelectionController({
    getMap: () => map,
    getActiveRegions: () => [{ id: 7 }],
    recordDebugSetFilter: () => {},
    debugSelectionLog: () => {}
  });

  assert.doesNotThrow(() => {
    controller.handleMapPointerMove({
      point: { x: 30, y: 40 }
    });
  });

  assert.equal(queriedCalls.length, 2);
  assert.deepEqual(queriedCalls[0].geometry, [30, 40]);
  assert.deepEqual(queriedCalls[1].layers, queriedCalls[0].layers);
  assert.deepEqual(queriedCalls[0].layers, [
    'region-buildings-7-extrusion',
    'region-buildings-7-line',
    'region-buildings-7-fill',
    'region-buildings-7-part-extrusion',
    'region-buildings-7-part-line',
    'region-buildings-7-part-fill'
  ]);
  assert.equal(canvas.style.cursor, '');
});

test('createMapSelectionController skips zoom on shift-click and forwards feature kind', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const { setMapSelectionShiftKey } = await loadModule('frontend/src/lib/stores/map.ts');
  const dispatches = [];
  let easeToCalls = 0;
  const map = {
    getLayer(layerId) {
      return { id: layerId };
    },
    queryRenderedFeatures(point, options: { layers?: string[] } = {}) {
      if (Array.isArray(options.layers) && options.layers.length === 2) {
        return [];
      }
      return [
        {
          id: 248,
          layer: { id: 'region-buildings-7-fill' },
          properties: {
            osm_type: 'way',
            osm_id: 42,
            feature_kind: 'building_part'
          }
        }
      ];
    },
    setFilter() {},
    setLayoutProperty() {},
    on() {},
    off() {},
    once() {},
    easeTo() {
      easeToCalls += 1;
    }
  };

  const controller = createMapSelectionController({
    getMap: () => map,
    getActiveRegions: () => [{ id: 7 }],
    recordDebugSetFilter: () => {},
    debugSelectionLog: () => {},
    dispatchBuildingClick: (payload) => dispatches.push(payload)
  });

  try {
    setMapSelectionShiftKey(false);
    controller.handleMapBuildingClick({
      originalEvent: { timeStamp: 4321, shiftKey: true },
      point: { x: 11, y: 17 },
      lngLat: { lng: 37.5, lat: 55.7 }
    });

    setMapSelectionShiftKey(true);
    controller.handleMapBuildingClick({
      originalEvent: { timeStamp: 4322, shiftKey: false },
      point: { x: 12, y: 18 },
      lngLat: { lng: 37.6, lat: 55.8 }
    });
  } finally {
    setMapSelectionShiftKey(false);
  }

  assert.equal(easeToCalls, 0);
  assert.equal(dispatches.length, 2);
  assert.equal(dispatches[0].shiftKey, true);
  assert.equal(dispatches[1].shiftKey, true);
  assert.equal(dispatches[0].featureKind, 'building_part');
  assert.equal(dispatches[1].featureKind, 'building_part');
});

test('createMapSelectionController applies selection filters for multi-selection store values', async () => {
  const { createMapSelectionController } = await loadMapSelectionController();
  const filters = [];
  const map = {
    getLayer(layerId) {
      return { id: layerId };
    },
    queryRenderedFeatures() {
      return [];
    },
    setFilter(layerId, filter) {
      filters.push({ layerId, filter });
    },
    setLayoutProperty() {},
    on() {},
    off() {},
    once() {},
    easeTo() {}
  };

  const controller = createMapSelectionController({
    getMap: () => map,
    getActiveRegions: () => [{ id: 7 }],
    recordDebugSetFilter: () => {},
    debugSelectionLog: () => {}
  });

  controller.applySelectionFromStore([
    { osmType: 'way', osmId: 10 },
    { osmType: 'relation', osmId: 11 }
  ]);

  assert.ok(filters.length > 0);
  assert.deepEqual(filters[0].filter, [
    'any',
    ['==', ['get', 'osm_key'], osmKey('way', 10)],
    ['==', ['get', 'osm_key'], osmKey('relation', 11)]
  ]);
});
