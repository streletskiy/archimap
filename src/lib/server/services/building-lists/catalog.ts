import type { BuildingListCatalog, BuildingListPhoto } from '../../../shared/types/building-lists';

const { createHash } = require('node:crypto');
const { parseTagsJson } = require('../../utils/building-feature-kind');
const { BuildingListError, schemas, parse } = require('./validation');

type EntryRevision = { id: string; version: number };

// Gallery edits also advance the entry version. Sort independently of UI ordering and database collation.
function contentRevision(entries: EntryRevision[]) {
  const revisions = entries.map((entry) => entry.id + ':' + entry.version).sort();
  return createHash('sha256').update(revisions.join('\n')).digest('hex');
}

function mapCategory(row) {
  return { title: row.title, description: row.description };
}

function mapList(row) {
  return {
    ...mapCategory(row),
    categoryId: row.category_id,
    edition: row.edition,
    period: row.period,
    published: Number(row.published) === 1
  };
}

function mapEntry(row) {
  return {
    ...mapCategory(row),
    listId: row.list_id,
    osmType: row.osm_type,
    osmId: Number(row.osm_id),
    status: row.status,
    rank: row.rank,
    nomination: row.nomination
  };
}

function mapBuilding(row) {
  const tags = parseTagsJson(row.tags_json);
  const address = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(', ');
  const buildingName = String(row.local_name || tags.name || row.local_address || address || '').trim();
  const available = row.lon != null && row.lat != null && Math.abs(row.lon) <= 180 && Math.abs(row.lat) <= 90;
  return { buildingName, available, lon: available ? Number(row.lon) : null, lat: available ? Number(row.lat) : null };
}

async function hasPublishedBuildingLists(db): Promise<boolean> {
  return Boolean(await db.prepare('SELECT 1 FROM building_lists WHERE published = 1 LIMIT 1').get());
}

function createCatalogReader(db) {
  // A single snapshot keeps publication, membership and photos consistent across concurrent changes.
  const read = db.transaction(async (admin: boolean): Promise<BuildingListCatalog> => {
    if (db.provider === 'postgres') await db.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const visible = admin ? '' : 'WHERE l.published = 1';
    const categories = await db
      .prepare(
        `
      SELECT c.id, c.version, c.title, c.description FROM building_list_categories c
      ${admin ? '' : 'WHERE EXISTS (SELECT 1 FROM building_lists l WHERE l.category_id = c.id AND l.published = 1)'}
      ORDER BY c.title_key, c.id
    `
      )
      .all();
    const lists = await db
      .prepare(
        `
      SELECT l.* FROM building_lists l ${visible}
      ORDER BY l.period DESC, l.edition DESC, l.title, l.id
    `
      )
      .all();
    const entries = await db
      .prepare(
        `
      SELECT e.*, bc.tags_json, ai.name AS local_name, ai.address AS local_address,
             (bc.min_lon + bc.max_lon) / 2.0 AS lon, (bc.min_lat + bc.max_lat) / 2.0 AS lat
      FROM building_list_entries e
      JOIN building_lists l ON l.id = e.list_id
      LEFT JOIN osm.building_contours bc ON bc.osm_type = e.osm_type AND bc.osm_id = e.osm_id
      LEFT JOIN local.architectural_info ai ON ai.osm_type = e.osm_type AND ai.osm_id = e.osm_id
      ${visible}
      ORDER BY e.list_id, e.rank NULLS LAST, e.title, e.id
    `
      )
      .all();
    // Never materialize image bytes when loading the map.
    const photos = await db
      .prepare(
        `
      SELECT p.id, p.entry_id, p.caption
      FROM building_list_photos p
      JOIN building_list_entries e ON e.id = p.entry_id
      JOIN building_lists l ON l.id = e.list_id
      ${visible}
      ORDER BY p.entry_id, p.position
    `
      )
      .all();
    const byEntry = new Map<string, BuildingListPhoto[]>();
    for (const { id, entry_id: entryId, caption } of photos) {
      const url = `/api/${admin ? 'admin/' : ''}building-lists/photos/${id}`;
      const items = byEntry.get(entryId) || [];
      items.push({ id, url, caption });
      byEntry.set(entryId, items);
    }
    const revisions = new Map<string, EntryRevision[]>();
    if (admin) {
      for (const entry of entries) {
        const group = revisions.get(entry.list_id) ?? [];
        group.push(entry);
        revisions.set(entry.list_id, group);
      }
    }
    return {
      categories,
      lists: lists.map((row) => ({
        id: row.id,
        version: row.version,
        ...mapList(row),
        ...(admin ? { contentRevision: contentRevision(revisions.get(row.id) ?? []) } : {})
      })),
      entries: entries.map((row) => ({
        id: row.id,
        version: row.version,
        ...mapEntry(row),
        ...mapBuilding(row),
        photos: byEntry.get(row.id) || []
      }))
    };
  });

  async function photo(photoId: string, admin: boolean, size?: string) {
    if (size != null && size !== 'thumb') throw new BuildingListError('INVALID');
    const row = await db
      .prepare(
        `
      SELECT p.${size === 'thumb' ? 'thumbnail' : 'image'} AS bytes FROM building_list_photos p
      JOIN building_list_entries e ON e.id = p.entry_id
      JOIN building_lists l ON l.id = e.list_id
      WHERE p.id = ? ${admin ? '' : 'AND l.published = 1'}
    `
      )
      .get(parse(schemas.id, photoId));
    if (!row) throw new BuildingListError('NOT_FOUND');
    return row.bytes;
  }

  return { read, photo };
}

module.exports = { createCatalogReader, hasPublishedBuildingLists, contentRevision, mapCategory, mapList, mapEntry };
