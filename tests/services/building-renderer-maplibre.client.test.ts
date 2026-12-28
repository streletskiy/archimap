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

test('untagged roofs inherit the facade independently of feature ID and theme', async () => {
  const roofs = await loadRoofModule();
  const ring = [[0, 0], [0.0002, 0], [0.0002, 0.0001], [0, 0.0001], [0, 0]];
  const build = (id, properties, wallColor, roofColor) => roofs.build(
    { id, centroid: [0, 0], polygons: [[ring]], properties },
    { shape: 'gabled', height: 8, minHeight: 0, roofHeight: 2, wallColor, roofColor }
  ).mesh;
  const defaults = { render_roof_color: '#d3d3d1', render_roof_dark_color: '#64748b' };
  for (const fill of Object.values(defaults)) {
    const a = build(340473292, defaults, fill, fill);
    const b = build(340473294, defaults, fill, fill);
    assert.deepEqual(a.colors, b.colors);
    const facade = build(1, defaults, '#9c6a6a', fill);
    assert.notDeepEqual(facade.colors, a.colors);
    assert.deepEqual(facade.colors, build(2, {}, '#9c6a6a', '#a05040').colors);
    // Either theme grey can also be the literal colour of a tagged roof.
    const tagged = build(3, { render_roof_color: fill, render_roof_dark_color: fill }, '#9c6a6a', fill);
    const faces = new Set();
    for (let i = 0; i < tagged.colors.length; i += 3) {
      const vertical = Math.abs(tagged.normals[i + 1]) < 1e-6;
      faces.add(vertical);
      const expected = vertical ? facade : a;
      assert.deepEqual(tagged.colors.slice(i, i + 3), expected.colors.slice(i, i + 3));
    }
    assert.equal(faces.size, 2);
  }
});

test('a gable ridge follows the bend in the Kremlin wall west of Nikolskaya tower', async () => {
  const roofs = await loadRoofModule();
  // OpenStreetMap relation 2906519. Both long sides bend near the middle.
  const ring = [
    [43.999042, 56.3258237], [43.9990832, 56.3258211], [44.0001891, 56.3257497],
    [44.001202, 56.3257179], [44.001186, 56.325759], [44.0001958, 56.3257897],
    [43.9990423, 56.3258602], [43.999042, 56.3258237]
  ];
  const footprint = {
    id: 2906519, centroid: [44.00019245, 56.3257697], polygons: [[ring]],
    properties: { render_roof_color: '#808080', render_roof_dark_color: '#808080' }
  };
  const props = { shape: 'gabled', height: 12, minHeight: 0, wallColor: '#9c6a6a', roofColor: '#808080' };
  for (const outline of [ring, [...ring].reverse()]) {
    const { mesh, roofHeight } = roofs.build({ ...footprint, polygons: [[outline]] }, props);
    assert.ok(roofHeight > 1.2 && roofHeight < 1.3);
    const gables = mesh.normals.filter((n, i) => i % 9 === 1 && Math.abs(n) < 1e-6);
    assert.equal(gables.length, 2);
    const ridge = [];
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const [x, y, z] = mesh.positions.slice(i, i + 3);
      if (y === roofHeight) ridge.push([x, z]);
    }
    assert.ok(ridge.some(([x, z]) => Math.hypot(x, z) < 0.4));
    assert.ok(ridge.some(([x]) => x < -65) && ridge.some(([x]) => x > 60));
  }
  assert.equal(roofs.build(footprint, { ...props, roofHeight: 1.8 }).roofHeight, 1.8);
});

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
  const footprint = { id: 152696928, centroid: [44.017617, 56.328086], polygons: [[ring]], properties: {} };
  const props = { shape: 'hipped', height: 6.4, minHeight: 0, roofAbove: true, wallColor: '#a47880' };
  const { mesh, roofHeight } = roofs.build(footprint, props);
  assert.ok(roofHeight > 5 && roofHeight < 5.5);
  assert.equal(mesh.colors.length, mesh.positions.length);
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

test('the five Lubyanka courtyards have local ridges after stitching tile seams', async () => {
  const roofs = await loadRoofModule();
  // OSM contributors, relation 530604. Joined tile rings in 1e-7 degree offsets.
  const rings = [
    [
      [-9675, -4690], [-4806, -6969], [-5061, -7127], [-4189, -7505], [-3961, -7361],
      [-1159, -6169], [880, -5366], [880, -5369], [3468, -4350], [2932, -3981],
      [9088, -1302], [9731, -879], [10549, -1189], [11153, -721], [10147, -291],
      [9999, 200], [9450, 698], [7116, 1709], [7109, 1709], [1108, 4305],
      [250, 4538], [-877, 4538], [-1749, 4357], [-2339, 4055], [-4305, 1709],
      [-4310, 1709], [-9675, -4690]
    ],
    [
      [-6416, -4267], [-4578, -2049], [-3881, -2230], [-4082, -2471], [-2151, -3513],
      [-1655, -3400], [-1132, -3679], [-4404, -5105], [-6416, -4267]
    ],
    [
      [-4096, -1619], [-2205, 803], [-2084, 743], [-2079, 743], [-1480, 456],
      [-1829, 222], [-931, -329], [-2982, -1928], [-4096, -1619]
    ],
    [
      [-1883, 1226], [-448, 2939], [-45, 2992], [2556, 1860], [2355, 1709],
      [2355, 1709], [880, 607], [880, 606], [317, 185], [-1883, 1226]
    ],
    [
      [-984, -2902], [1349, -1430], [2127, -1770], [2422, -1709], [2597, -1853],
      [2597, -1851], [2878, -2079], [880, -2864], [880, -2868], [-354, -3354],
      [-984, -2902]
    ],
    [
      [2208, -736], [2597, -472], [2597, -469], [4363, 743], [4367, 743],
      [4648, 939], [6942, -27], [7076, -155], [7089, -253], [7009, -374],
      [3897, -1702], [3495, -1362], [2597, -925], [2597, -925], [2208, -736]
    ]
  ].map(ring => ring.map(([x, y]) => [37.628 + x / 1e7, 55.761 + y / 1e7]));
  const footprint = { id: 530604, centroid: [37.628126, 55.760891], polygons: [rings], properties: {} };
  const props = { shape: 'gabled', height: 28.8, minHeight: 0, roofAbove: true, roofAngle: 30, wallColor: '#d3d3d1' };
  const { mesh, roofHeight } = roofs.build(footprint, props);
  assert.ok(roofHeight > 6.4 && roofHeight < 6.8);
  assert.ok(mesh.normals.every((n, i) => i % 3 !== 1 || n > 0));
  assert.equal(roofs.build(footprint, { ...props, roofHeight: 3 }).roofHeight, 3);
});

test('Minina 15B has a two-slope mansard along both wings without raised vertical walls', async () => {
  const roofs = await loadRoofModule();
  // OpenStreetMap contributors, way 152696525. Tile ring in 1e-7 degree offsets.
  const ring = [
    [-8360, 1081], [-6898, 709], [-6724, 924], [-139, -749], [-273, -905],
    [1202, -1277], [2114, -169], [1430, 2], [2503, 1289], [2731, 1229],
    [3455, 2107], [3669, 2055], [4380, 2917], [4595, 2858], [5413, 3847],
    [4984, 3958], [4917, 3876], [4193, 4062], [3911, 3735], [3562, 3824],
    [3428, 3668], [2784, 3832], [2154, 3073], [1738, 3185], [1336, 2702],
    [1577, 2642], [1349, 2367], [920, 2478], [411, 1876], [746, 1794],
    [531, 1534], [-19, 1675], [-595, 991], [-1199, 1147], [-1279, 1051],
    [-1883, 1207], [-1735, 1371], [-2687, 1601], [-2821, 1430], [-3693, 1653],
    [-3559, 1824], [-4431, 2047], [-4565, 1884], [-6791, 2441], [-6952, 2233],
    [-7328, 2330], [-8360, 1081]
  ].map(([x, y]) => [44.019 + x / 1e7, 56.3264 + y / 1e7]);
  const footprint = { id: 152696525, centroid: [44.018958, 56.32638], polygons: [[ring]], properties: {} };
  const props = { shape: 'mansard', height: 22.4, minHeight: 0, roofAbove: true, wallColor: '#d3d3d1' };
  const { mesh, roofHeight } = roofs.build(footprint, props);
  assert.ok(roofHeight > 4.6 && roofHeight < 4.9);
  const slopes = mesh.normals.filter((_, i) => i % 3 === 1);
  assert.ok(slopes.every(n => n > 0));
  assert.ok(slopes.some(n => n < 0.75) && slopes.some(n => n > 0.9));
  assert.equal(roofs.build(footprint, { ...props, roofHeight: 3 }).roofHeight, 3);
});

test('hipped roofs leave the inner courtyard open', async () => {
  const roofs = await loadRoofModule();
  const square = (d) => [[-d, -d], [d, -d], [d, d], [-d, d], [-d, -d]];
  const footprint = {
    id: 2, centroid: [0, 0], polygons: [[square(0.00015), square(0.00005).reverse()]], properties: {}
  };
  const { mesh, roofHeight } = roofs.build(footprint, {
    shape: 'hipped', height: 12, minHeight: 0, roofAngle: 45, wallColor: '#d3d3d1'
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
  const { createExpression, featureFilter } = require('../../frontend/node_modules/@maplibre/maplibre-gl-style-spec');
  const flatRoof = featureFilter(cap.filter, 'layers[0].filter');
  const drawsCap = (properties) => flatRoof.filter(
    { zoom: 17 }, { type: 'Polygon', properties: { feature_kind: 'building', ...properties } }
  );
  assert.equal(drawsCap({ render_facade_color: '#ff0000' }), false);
  assert.equal(drawsCap({ render_roof_color: '#008000' }), true);
  assert.equal(drawsCap({ render_roof_color: '#008000', render_roof_shape: 'hipped' }), false);
  const wallIds = ['region-buildings-7-extrusion', 'region-buildings-7-part-extrusion'];
  const evaluate = (paint, properties) => {
    const compiled = createExpression(paint, { type: 'color' });
    assert.equal(compiled.result, 'success');
    return compiled.value.evaluate({ zoom: 16 }, { type: 'Polygon', properties }).toString();
  };
  const kremlin = { render_facade_color: '#b22222' };
  assert.equal(evaluate(initialColor, kremlin), 'rgba(156,106,106,1)');
  assert.equal(evaluate(initialColor, {}), 'rgba(211,211,209,1)');
  assert.equal(evaluate(initialColor, { render_roof_color: '#ff0000' }), 'rgba(211,211,209,1)');
  for (const theme of ['light', 'dark', 'light']) {
    const layers = { map, theme, extrusionLayerIds: [wallIds[0]], partExtrusionLayerIds: [wallIds[1]] };
    renderer.applyBuildingThemePaint({ ...layers, colorsEnabled: false });
    for (const id of wallIds) {
      assert.equal(map.getLayer(id).paint['fill-extrusion-color'], theme === 'dark' ? '#64748b' : '#d3d3d1');
    }
    assert.equal(cap.layout.visibility, 'none');
    renderer.applyBuildingThemePaint({ ...layers, colorsEnabled: true });
    assert.equal(cap.layout.visibility, 'visible');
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
