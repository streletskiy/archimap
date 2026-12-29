import type { BuildingListMutation } from '../../../shared/types/building-lists';

const { randomUUID } = require('node:crypto');
const { BuildingListError, schemas, parse } = require('./validation');
const { contentRevision, mapCategory, mapList, mapEntry } = require('./catalog');
const { normalizePhoto } = require('./photos');

const tables = {
  categories: 'building_list_categories',
  lists: 'building_lists',
  entries: 'building_list_entries'
} as const;
type Resource = keyof typeof tables;

function identity(value: string) {
  return value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
}

function createListMutations(db) {
  // Lock the version we checked for the whole edit. SQLite serializes transactions in the DB adapter.
  async function current(resource: Resource, id: string, version: number) {
    const row = await db
      .prepare(
        `
      SELECT * FROM ${tables[resource]} WHERE id = ? ${db.provider === 'postgres' ? 'FOR UPDATE' : ''}
    `
      )
      .get(id);
    if (!row) throw new BuildingListError('NOT_FOUND');
    if (row.version !== version) throw new BuildingListError('STALE');
    return row;
  }

  async function fields(resource: Resource, input, row) {
    switch (resource) {
      case 'categories': {
        const { title, description } = parse(schemas.category, row ? { ...mapCategory(row), ...input } : input);
        return { title, title_key: identity(title), description };
      }
      case 'lists': {
        const { title, description, edition, period, categoryId, published } = parse(
          schemas.list,
          row ? { ...mapList(row), ...input } : input
        );
        return {
          category_id: categoryId,
          title,
          identity_key: JSON.stringify([categoryId, identity(title), identity(edition), identity(period)]),
          description,
          edition,
          period,
          published: published ? 1 : 0
        };
      }
      case 'entries': {
        const { listId, osmType, osmId, title, description, rank, nomination, status } = parse(
          schemas.entry,
          row ? { ...mapEntry(row), ...input } : input
        );
        if (row && (listId !== row.list_id || osmType !== row.osm_type || osmId !== Number(row.osm_id))) {
          throw new BuildingListError('INVALID');
        }
        // Keep existing editorial content editable even if the current OSM import lost the building.
        if (!row) {
          const building = await db
            .prepare('SELECT 1 FROM osm.building_contours WHERE osm_type = ? AND osm_id = ?')
            .get(osmType, osmId);
          if (!building) throw new BuildingListError('BUILDING_NOT_FOUND');
        }
        return { list_id: listId, osm_type: osmType, osm_id: osmId, title, description, rank, nomination, status };
      }
    }
  }

  const save = db.transaction(async (resource: Resource, body, rawId?: string): Promise<BuildingListMutation> => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BuildingListError('INVALID');
    const updating = rawId !== undefined;
    const id = updating ? parse(schemas.id, rawId) : randomUUID();
    const version = updating ? parse(schemas.version, body.version) : 0;
    const row = updating ? await current(resource, id, version) : null;
    const input = { ...body };
    if (updating) delete input.version;
    if (!Object.keys(input).length) throw new BuildingListError('INVALID');
    const record = await fields(resource, input, row);
    // Both table and column names come only from the resource definitions above.
    const columns = Object.keys(record);
    const values = Object.values(record);
    try {
      if (updating) {
        const assignments = columns.map((column) => column + ' = ?').join(', ');
        await db
          .prepare(
            `
          UPDATE ${tables[resource]} SET ${assignments}, version = version + 1 WHERE id = ?
        `
          )
          .run(...values, id);
      } else {
        const placeholders = columns.map(() => '?').join(', ');
        await db
          .prepare(
            `
          INSERT INTO ${tables[resource]} (id, ${columns.join(', ')}) VALUES (?, ${placeholders})
        `
          )
          .run(id, ...values);
      }
    } catch (error) {
      if (['23505', 'SQLITE_CONSTRAINT_UNIQUE'].includes(error.code)) throw new BuildingListError('DUPLICATE');
      if (['23503', 'SQLITE_CONSTRAINT_FOREIGNKEY'].includes(error.code)) throw new BuildingListError('NOT_FOUND');
      throw error;
    }
    return { id, version: version + 1 };
  });

  const remove = db.transaction(
    async (
      resource: Resource,
      rawId: string,
      rawVersion: string,
      rawRevision?: string
    ): Promise<BuildingListMutation> => {
      const id = parse(schemas.id, rawId);
      const version = parse(schemas.queryVersion, rawVersion);
      await current(resource, id, version);
      if (resource === 'categories') {
        const used = await db.prepare('SELECT 1 FROM building_lists WHERE category_id = ? LIMIT 1').get(id);
        if (used) throw new BuildingListError('NONEMPTY');
      }
      if (resource === 'lists') {
        const expected = parse(schemas.contentRevision, rawRevision);
        // The parent lock prevents new FK references. Lock existing entries until the cascade completes.
        const entries = await db
          .prepare(
            `
            SELECT id, version FROM building_list_entries WHERE list_id = ?
            ORDER BY id ${db.provider === 'postgres' ? 'FOR UPDATE' : ''}
          `
          )
          .all(id);
        if (contentRevision(entries) !== expected) throw new BuildingListError('STALE');
      }
      await db.prepare(`DELETE FROM ${tables[resource]} WHERE id = ?`).run(id);
      return { id, version };
    }
  );

  // The parent version also protects the gallery against stale uploads, renames and deletions.
  const changePhoto = db.transaction(async (id, version, change): Promise<BuildingListMutation> => {
    await current('entries', id, version);
    const photoId = await change();
    await db.prepare('UPDATE building_list_entries SET version = version + 1 WHERE id = ?').run(id);
    return { id, version: version + 1, photoId };
  });

  async function addPhoto(rawId: string, query, input: Buffer) {
    const id = parse(schemas.id, rawId);
    const version = parse(schemas.queryVersion, query.version);
    const caption = parse(schemas.caption, query.caption ?? '');
    const replaceId = parse(schemas.id.optional(), query.replaceId);
    const { image, thumbnail } = await normalizePhoto(input);
    return changePhoto(id, version, async () => {
      const photoId = randomUUID();
      if (replaceId) {
        // Same gallery slot, fresh URL and position. Never free a slot before decoding the new image.
        const result = await db
          .prepare(
            `UPDATE building_list_photos SET id = ?, position = ?, caption = ?, image = ?, thumbnail = ?
             WHERE entry_id = ? AND id = ?`
          )
          .run(photoId, version, caption, image, thumbnail, id, replaceId);
        if (!result.changes) throw new BuildingListError('NOT_FOUND');
        return photoId;
      }
      const count = await db.prepare('SELECT COUNT(*) AS n FROM building_list_photos WHERE entry_id = ?').get(id);
      if (Number(count.n) >= 12) throw new BuildingListError('PHOTO_LIMIT');
      await db
        .prepare(
          `
        INSERT INTO building_list_photos (id, entry_id, position, caption, image, thumbnail)
        VALUES (?, ?, ?, ?, ?, ?)
      `
        )
        .run(photoId, id, version, caption, image, thumbnail);
      return photoId;
    });
  }

  function editPhoto(rawId: string, rawPhotoId: string, body) {
    const id = parse(schemas.id, rawId);
    const photoId = parse(schemas.id, rawPhotoId);
    const { version, caption } = parse(schemas.photo, body);
    return changePhoto(id, version, async () => {
      const result = await db
        .prepare('UPDATE building_list_photos SET caption = ? WHERE entry_id = ? AND id = ?')
        .run(caption, id, photoId);
      if (!result.changes) throw new BuildingListError('NOT_FOUND');
      return photoId;
    });
  }

  function removePhoto(rawId: string, rawPhotoId: string, rawVersion: string) {
    const id = parse(schemas.id, rawId);
    const photoId = parse(schemas.id, rawPhotoId);
    const version = parse(schemas.queryVersion, rawVersion);
    return changePhoto(id, version, async () => {
      const result = await db
        .prepare('DELETE FROM building_list_photos WHERE entry_id = ? AND id = ?')
        .run(id, photoId);
      if (!result.changes) throw new BuildingListError('NOT_FOUND');
      return photoId;
    });
  }

  return { save, remove, addPhoto, editPhoto, removePhoto };
}

module.exports = { createListMutations };
