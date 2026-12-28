export const DEFAULT_BUILDING_LEVEL_HEIGHT_METERS = 3.2;
export const DEFAULT_BUILDING_EXTRUSION_LEVELS = 1;

function roundMeterValue(value: unknown) {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) return 0;
  return Math.round(Math.max(0, normalized) * 100) / 100;
}

function parseTagNumber(value: unknown) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const normalized = text.replace(',', '.');
  const match = normalized.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function readFirstNumericTag(tags: Record<string, unknown>, keys: string[] = []) {
  for (const key of Array.isArray(keys) ? keys : []) {
    if (!Object.prototype.hasOwnProperty.call(tags || {}, key)) continue;
    const value = parseTagNumber(tags?.[key]);
    if (Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}

type Tags = Record<string, unknown>;

export function explicitBuildingHeight(tags: Tags) {
  return readFirstNumericTag(tags, ['building:height', 'height']) ?? 0;
}

export function buildingHeights(tags: Tags = {}) {
  const levels = readFirstNumericTag(tags, ['building:levels', 'levels']) ?? 0;
  const minLevel = readFirstNumericTag(tags, ['building:min_level', 'min_level']) ?? 0;
  const minHeight = readFirstNumericTag(tags, ['building:min_height', 'min_height']) ?? 0;
  const base = Math.max(0, minHeight, minLevel * DEFAULT_BUILDING_LEVEL_HEIGHT_METERS);
  const height = explicitBuildingHeight(tags);
  // OSM counts skipped storeys in building:levels. Both tops are measured
  // from ground. Only a missing or invalid top needs a storey above the base.
  const top = height > base ? height : levels * DEFAULT_BUILDING_LEVEL_HEIGHT_METERS;
  const fallback = base + DEFAULT_BUILDING_EXTRUSION_LEVELS * DEFAULT_BUILDING_LEVEL_HEIGHT_METERS;
  return {
    renderHeightMeters: roundMeterValue(top > base ? top : fallback),
    renderMinHeightMeters: roundMeterValue(base)
  };
}

export function buildingExtrusionProperties(tags: Tags = {}) {
  const { renderHeightMeters, renderMinHeightMeters } = buildingHeights(tags);
  return { render_height_m: renderHeightMeters, render_min_height_m: renderMinHeightMeters };
}
