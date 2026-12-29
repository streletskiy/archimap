import type { BuildingListEntry } from '$shared/types/building-lists';
import { hasPosition } from '../building-lists.js';

function unwrap(lon: number, ref: number) {
  return lon + 360 * Math.round((ref - lon) / 360);
}

export function fitCollection(map, items: BuildingListEntry[], mobile: boolean, reduced: boolean) {
  const points = items.filter(hasPosition);
  if (!points.length) return;
  let west = points[0].lon;
  let east = west;
  let south = points[0].lat;
  let north = south;
  for (const point of points) {
    const lon = unwrap(point.lon, points[0].lon);
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    north = Math.max(north, point.lat);
    south = Math.min(south, point.lat);
  }
  const {clientHeight, clientWidth} = map.getContainer();
  const top = Math.min(mobile ? 110 : 150, clientHeight * 0.3);
  const bottom = mobile ? Math.min(clientHeight * 0.54 + 20, clientHeight - top - 40) : 65;
  const left = mobile ? 38 : Math.min(465, clientWidth * 0.54);
  const right = mobile ? 60 : 94;
  const duration = reduced ? 0 : 460;
  if (west === east && north === south) {
    map.easeTo({center: [west, north], offset: [(left - right)/2, (top - bottom)/2], zoom: 16.8, duration});
    return;
  }
  map.fitBounds([[west, south], [east, north]], {
    padding: {top, left, bottom, right}, duration, maxZoom: 16.8, retainPadding: false
  });
}

type Marker = { x: number; y: number; items: BuildingListEntry[] };

// Group nearby pins in screen space, including pitched maps. A neighbour
// lookup in 9 cells avoids a pairwise scan of every entry on camera changes.
export function projectCollection(map, entries: BuildingListEntry[]) {
  const {clientHeight, clientWidth} = map.getContainer();
  const center = map.getCenter().lng;
  const size = 42;
  const grid = new Map<string, Marker>();
  const markers: Marker[] = [];
  for (const entry of entries) {
    if (!hasPosition(entry)) continue;
    const {x, y} = map.project([unwrap(entry.lon, center), entry.lat]);
    if (x < -size || x > clientWidth + size || y < -size || y > clientHeight + size) continue;
    const cx = Math.floor(x / size);
    const cy = Math.floor(y / size);
    let nearby: Marker | undefined;
    for (let i = cx-1; !nearby && i <= cx+1; i++) {
      for (let j = cy-1; j <= cy+1; j++) {
        const candidate = grid.get(i + ':' + j);
        if (candidate && Math.abs(candidate.x-x) < size && Math.abs(candidate.y-y) < size) {
          nearby = candidate;
          break;
        }
      }
    }
    if (nearby) nearby.items.push(entry);
    else {
      const pin = {x, y, items: [entry]};
      grid.set(cx + ':' + cy, pin);
      markers.push(pin);
    }
  }
  return markers;
}
