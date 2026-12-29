import colorNames from 'color-name';
import { explicitBuildingHeight } from './building-height';

// maplibre-landmarks FLOOR_M. Its num_floors input accepts fractional storeys.
// Keep the WebGL library lazy and out of server-side tile generation.
export const LANDMARKS_FLOOR_M = 3;

export const BUILDING_FILLS = { light: '#d3d3d1', dark: '#64748b' } as const;

// Optional render properties, shared by the PMTiles exporter and the GeoJSON fallback.
// Never infer a roof from the building class, materials or neighbouring buildings.
export const APPEARANCE_FIELDS = {
  render_facade_color: 'String',
  render_roof_color: 'String',
  render_roof_dark_color: 'String',
  render_roof_shape: 'String',
  render_roof_top_m: 'Number',
  render_roof_floors: 'Number',
  render_roof_height_m: 'Number',
  render_roof_angle: 'Number',
  render_roof_direction: 'String',
  render_roof_orientation: 'String'
} as const;

type Appearance = Partial<Record<keyof typeof APPEARANCE_FIELDS, string | number>>;

// Exclude unsupported shapes from the mesh source so their flat top can
// still use a tagged roof colour. Keep both OSM and Overture spellings.
export const BUILDING_ROOF_SHAPES = Object.freeze([
  'gabled', 'saltbox', 'hipped', 'half_hipped', 'side_hipped', 'side_half_hipped',
  'hipped_and_gabled', 'gambrel', 'mansard', 'skillion', 'round', 'bellcast_gable',
  'butterfly', 'crosspitched', 'sawtooth', 'pyramidal', 'cone', 'dome', 'onion',
  'double_saltbox', 'quadruple_saltbox', 'gabled_height_moved', 'gabled_irregular',
  'pitched', 'lean_to', 'monopitch', 'shed', 'pyramid', 'spherical'
]);
const shapes = new Set(BUILDING_ROOF_SHAPES);

function color(value: unknown) {
  const text = String(value ?? '').trim().toLowerCase();
  if (/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(text)) return text;
  return Object.hasOwn(colorNames, text)
    ? '#' + colorNames[text].map((n: number) => n.toString(16).padStart(2, '0')).join('')
    : '';
}

function metres(value: unknown) {
  const match = /^(\d+(?:[.,]\d+)?)\s*(?:m|metres?|meters?)?$/i.exec(String(value ?? '').trim());
  const number = match ? Number(match[1].replace(',', '.')) : 0;
  return Number.isFinite(number) ? number : 0;
}

function roofShape(tags: Record<string, unknown>) {
  return String(tags['roof:shape'] ?? tags['building:roof:shape'] ?? tags['building:shape'] ?? '').trim().toLowerCase();
}

function facadeColorTag(tags?: Record<string, unknown>) {
  return tags?.['building:colour'] ?? tags?.['building:color'] ?? tags?.colour;
}

function roofColorTag(tags?: Record<string, unknown>) {
  return tags?.['roof:colour'] ?? tags?.['roof:color'] ?? tags?.['building:roof:colour'] ?? tags?.['building:roof:color'];
}

export function buildingAppearance(
  tags: Record<string, unknown>,
  top: number,
  base: number,
  suppressRoof = false,
  parent?: Record<string, unknown>
): Appearance {
  const props: Appearance = {};
  // Facade, roof colour and shape are independent overrides, including on flat
  // parts. Never derive facade colour from the roof or inherit the outline height.
  const facade = color(facadeColorTag(tags) ?? facadeColorTag(parent));
  if (facade) props.render_facade_color = facade;
  if (suppressRoof || !(top > base)) return props;

  const roof = color(roofColorTag(tags) ?? roofColorTag(parent));
  if (roof) props.render_roof_color = roof;
  const ownShape = roofShape(tags);
  const inherited = !ownShape && parent && shapes.has(roofShape(parent).replaceAll('-', '_')) ? parent : undefined;
  const shape = ownShape || (inherited ? roofShape(inherited) : '');
  if (!shapes.has(shape.replaceAll('-', '_'))) return props;

  // An explicit height includes the roof, whereas building:levels counts only
  // storeys below it. Keep the existing extrusion intact until the mesh is ready.
  const height = metres(tags['roof:height']);
  const hasHeight = explicitBuildingHeight(tags) > base;
  if (height > 0 && (height > 500 || (hasHeight && height > top - base))) return props;
  // RoofsLayer reads a property, not a paint expression, and otherwise paints
  // uncoloured roofs brown. Use the existing theme fills only on shaped roofs.
  props.render_roof_color = roof || BUILDING_FILLS.light;
  props.render_roof_dark_color = roof || BUILDING_FILLS.dark;
  props.render_roof_shape = shape;
  if (hasHeight || height > 0) {
    props.render_roof_top_m = hasHeight ? top : top + height;
  } else {
    // Omit height to activate roofAbove. The plugin then leaves the walls
    // intact and starts its inferred roof at exactly our extrusion top.
    props.render_roof_floors = top / LANDMARKS_FLOOR_M;
  }
  if (height > 0) props.render_roof_height_m = height;
  const angle = Number(tags['roof:angle'] ?? inherited?.['roof:angle']);
  if (angle > 0 && angle < 90) props.render_roof_angle = angle;
  const direction = String(tags['roof:direction'] ?? inherited?.['roof:direction'] ?? '').trim().toUpperCase();
  if (/^(?:[NSEW]{1,3}|\d{1,3}(?:\.\d+)?)$/.test(direction)) props.render_roof_direction = direction;
  const orientation = tags['roof:orientation'] ?? inherited?.['roof:orientation'];
  if (orientation === 'along' || orientation === 'across') props.render_roof_orientation = orientation;
  return props;
}
