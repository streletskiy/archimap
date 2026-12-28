const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

let importCounter = 0;

async function loadBuildingRendererMapLibre() {
  const modulePath = path.join(
    process.cwd(),
    'frontend',
    'src',
    'lib',
    'services',
    'map',
    'building-renderer-maplibre.ts'
  );
  return import(`${pathToFileURL(modulePath).href}?v=${(importCounter += 1)}`);
}

function createMapStub() {
  const sources = new Map();
  const layers = new Map();
  const layoutCalls = [];

  function setLayerOrder(entries) {
    layers.clear();
    for (const [layerId, layer] of entries) {
      layers.set(layerId, layer);
    }
  }

  return {
    sources,
    layers,
    layoutCalls,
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
    },
    removeLayer(layerId) {
      layers.delete(layerId);
    },
    removeSource(sourceId) {
      sources.delete(sourceId);
    },
    setPaintProperty(layerId, name, value) {
      const layer = layers.get(layerId);
      if (!layer) return;
      layer.paint = layer.paint || {};
      layer.paint[name] = value;
    },
    setLayoutProperty(layerId, name, value) {
      layoutCalls.push({ layerId, name, value });
      const layer = layers.get(layerId);
      if (!layer) return;
      layer.layout = layer.layout || {};
      layer.layout[name] = value;
    },
    setFilter(layerId, filter) {
      const layer = layers.get(layerId);
      if (!layer) return;
      layer.filter = filter;
    },
    getStyle() {
      return {
        layers: Array.from(layers.values())
      };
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
    }
  };
}

async function loadRoofModule() {
  const modulePath = path.resolve('frontend/src/lib/services/map/hipped-roofs.ts');
  const { createRoofModule } = await import(pathToFileURL(modulePath).href);
  return createRoofModule({ id: 'roofs', source: 'region', extrusionLayer: 'walls' });
}

test('hipped roofs meet the walls at both setbacks on Minina 18/3', async () => {
  const roofs = await loadRoofModule();
  // OpenStreetMap way 152696928, including the two projecting wings.
  const ring = [
    [44.0173926, 56.3280222], [44.0177193, 56.3279334], [44.0177957, 56.3280197],
    [44.0178466, 56.3280059], [44.0178752, 56.3280382], [44.0178266, 56.3280515],
    [44.0178527, 56.328081], [44.017597, 56.3281506], [44.0176426, 56.3282021],
    [44.0175694, 56.328222], [44.017505, 56.3281493], [44.0174063, 56.3280377],
    [44.0173926, 56.3280222]
  ];
  const footprint = { id: 152696928, centroid: [44.017617, 56.328086], polygons: [[ring]] };
  const props = { shape: 'hipped', height: 6.4, minHeight: 0, roofAbove: true };
  const { mesh, roofHeight } = roofs.build(footprint, props);
  assert.ok(roofHeight > 5 && roofHeight < 5.5);
  assert.ok(mesh.normals.every((n, i) => i % 3 !== 1 || n > 0));
  const eaves = new Set();
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const [x, y, z] = mesh.positions.slice(i, i + 3);
    if (y === 0) eaves.add([x, z].join(','));
  }
  assert.equal(eaves.size, ring.length - 1);
  const tagged = roofs.build(footprint, { ...props, roofAbove: false, roofHeight: 2 });
  assert.equal(tagged.roofHeight, 2);
  assert.equal(Math.max(...tagged.mesh.positions.filter((_, i) => i % 3 === 1)), 2);
});

test('hipped roofs leave the inner courtyard open', async () => {
  const roofs = await loadRoofModule();
  const square = (d) => [[-d, -d], [d, -d], [d, d], [-d, d], [-d, -d]];
  const footprint = {
    id: 2, centroid: [0, 0], polygons: [[square(0.00015), square(0.00005).reverse()]]
  };
  const { mesh, roofHeight } = roofs.build(footprint, {
    shape: 'hipped', height: 12, minHeight: 0, roofAngle: 45
  });
  assert.ok(roofHeight > 5.5 && roofHeight < 5.6);
  assert.ok(mesh.normals.every((n, i) => i % 3 !== 1 || n > 0));
  for (let i = 0; i < mesh.positions.length; i += 9) {
    const triangle = mesh.positions.slice(i, i + 9);
    assert.ok([0, 2].some((axis) => [1, -1].some((sign) =>
      [0, 3, 6].every((offset) => sign * triangle[offset + axis] > 5.5))));
  }
});

test('building-renderer-maplibre adds region layers through the backend contract', async () => {
  const { BUILDING_RENDERER_KIND, getMapLibreBuildingRenderer } = await loadBuildingRendererMapLibre();
  const renderer = getMapLibreBuildingRenderer();
  const map = createMapStub();

  assert.equal(BUILDING_RENDERER_KIND, 'maplibre-extrusion');
  assert.equal(renderer.kind, 'maplibre-extrusion');

  renderer.ensureRegionBuildingSourceAndLayers({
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
    origin: 'http://localhost',
    buildings3dEnabled: true,
    buildingPartsVisible: true
  });

  assert.deepEqual(map.getSource('region-buildings-7'), {
    type: 'vector',
    url: 'pmtiles://http://localhost/regions/demo.pmtiles'
  });
  assert.equal(map.getLayer('region-buildings-7-extrusion').layout.visibility, 'visible');
  assert.equal(map.getLayer('region-buildings-7-fill').layout.visibility, 'none');
  assert.equal(map.getLayer('region-buildings-7-part-extrusion').layout.visibility, 'visible');
  assert.equal(map.getLayer('region-buildings-7-part-fill').layout.visibility, 'none');
  const originalHeight = ['coalesce', ['to-number', ['get', 'render_height_m']], 0];
  const { 'fill-extrusion-color': initialColor, ...wallPaint } = map.getLayer('region-buildings-7-extrusion').paint;
  assert.deepEqual(wallPaint, {
    'fill-extrusion-opacity': 1,
    'fill-extrusion-base': ['coalesce', ['to-number', ['get', 'render_min_height_m']], 0],
    'fill-extrusion-height': [
      'case',
      ['>', ['coalesce', ['feature-state', 'landmarks:roof'], 0], 0],
      ['coalesce', ['get', 'render_roof_top_m'], originalHeight],
      originalHeight
    ],
    'fill-extrusion-vertical-gradient': false
  });
  const cap = map.getLayer('region-buildings-7-flat-roofs');
  assert.deepEqual(cap.paint['fill-extrusion-base'], cap.paint['fill-extrusion-height']);
  assert.deepEqual(cap.paint['fill-extrusion-color'], ['to-color', ['get', 'render_roof_color'], '#d3d3d1']);
  const { createExpression } = require('../../frontend/node_modules/@maplibre/maplibre-gl-style-spec');
  const wallIds = ['region-buildings-7-extrusion', 'region-buildings-7-part-extrusion'];
  const evaluate = (paint, properties) => {
    const compiled = createExpression(paint, { type: 'color' });
    assert.equal(compiled.result, 'success');
    return compiled.value.evaluate({ zoom: 16 }, { type: 'Polygon', properties }).toString();
  };
  const kremlin = { render_facade_color: '#b22222' };
  assert.equal(evaluate(initialColor, kremlin), 'rgba(156,106,106,1)');
  assert.equal(evaluate(initialColor, {}), 'rgba(211,211,209,1)');
  for (const theme of ['light', 'dark', 'light']) {
    renderer.applyBuildingThemePaint({ map, theme, extrusionLayerIds: [wallIds[0]], partExtrusionLayerIds: [wallIds[1]] });
    for (const id of wallIds) {
      const paint = map.getLayer(id).paint['fill-extrusion-color'];
      assert.equal(evaluate(paint, kremlin), 'rgba(156,106,106,1)');
      assert.equal(evaluate(paint, {}), theme === 'dark' ? 'rgba(100,116,139,1)' : 'rgba(211,211,209,1)');
    }
  }
});

test('building-renderer-maplibre switches building overlays in 3d mode', async () => {
  const { getMapLibreBuildingRenderer } = await loadBuildingRendererMapLibre();
  const renderer = getMapLibreBuildingRenderer();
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

  renderer.applyBuildingPartsLayerVisibility({
    map,
    buildings3dEnabled: true,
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

  assert.equal(map.getLayer('region-buildings-7-extrusion').layout.visibility, 'visible');
  assert.equal(map.getLayer('region-buildings-7-fill').layout.visibility, 'none');
  assert.equal(map.getLayer('region-buildings-7-part-extrusion').layout.visibility, 'visible');
  assert.equal(map.getLayer('region-buildings-7-part-fill').layout.visibility, 'none');
  assert.equal(map.getLayer('region-buildings-7-hover-extrusion').layout.visibility, 'visible');
  assert.equal(map.getLayer('region-buildings-7-hover-fill').layout.visibility, 'none');
  assert.equal(map.getLayer('region-buildings-7-selected-extrusion').layout.visibility, 'visible');
  assert.equal(map.getLayer('region-buildings-7-selected-fill').layout.visibility, 'none');
});
