const { sendCompressedJson } = require('../infra/http-cache.infra');
const { BuildingListError } = require('../services/building-lists/validation');
const { createCatalogReader } = require('../services/building-lists/catalog');
const { createListMutations } = require('../services/building-lists/mutations');
const { readUpload } = require('../services/building-lists/photos');

function registerBuildingListRoutes(deps: LooseRecord) {
  const { app, db, requireCsrfSession, requireAuth, requireAdmin, logger } = deps;
  const { publicApiRateLimiter, adminApiRateLimiter, listThumbnailRateLimiter, listPhotoRateLimiter } = deps;
  const catalog = createCatalogReader(db);
  const mutations = createListMutations(db);
  const root = '/api/admin/building-lists';
  const adminOnly = [requireAuth, requireAdmin];
  const write = [adminApiRateLimiter, requireCsrfSession, ...adminOnly];

  function limitPhoto(req, res, next) {
    const limiter = req.query.size === 'thumb' ? listThumbnailRateLimiter : listPhotoRateLimiter;
    return limiter(req, res, next);
  }

  function handle(handler) {
    return async (req, res) => {
      res.setHeader('Cache-Control', 'private, no-store');
      try {
        return await handler(req, res);
      } catch (error) {
        if (error instanceof BuildingListError) {
          return res.status(error.status).json({ code: error.code, error: error.message });
        }
        logger?.error?.('building_list_request_failed', { method: req.method, code: error?.code });
        return res.status(500).json({ code: 'ERR_INTERNAL', error: 'Building list request failed' });
      }
    };
  }

  function registerReads(path: string, admin: boolean) {
    const middleware = admin ? adminOnly : [];
    app.get(
      path,
      admin ? adminApiRateLimiter : publicApiRateLimiter,
      ...middleware,
      handle(async (req, res) => sendCompressedJson(req, res, await catalog.read(admin)))
    );
    app.get(
      `${path}/photos/:photoId`,
      limitPhoto,
      ...middleware,
      handle(async (req, res) => {
        const bytes = await catalog.photo(req.params.photoId, admin, req.query.size);
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(bytes);
      })
    );
  }

  registerReads('/api/building-lists', false);
  registerReads(root, true);

  for (const resource of ['categories', 'lists', 'entries']) {
    const path = `${root}/${resource}`;
    app.post(
      path,
      ...write,
      handle(async (req, res) => res.json(await mutations.save(resource, req.body)))
    );
    app.put(
      `${path}/:id`,
      ...write,
      handle(async (req, res) => {
        return res.json(await mutations.save(resource, req.body, req.params.id));
      })
    );
    app.delete(
      `${path}/:id`,
      ...write,
      handle(async (req, res) => {
        return res.json(await mutations.remove(resource, req.params.id, req.query.version, req.query.contentRevision));
      })
    );
  }

  const photos = `${root}/entries/:id/photos`;
  app.post(
    photos,
    ...write,
    handle(async (req, res) => {
      return res.json(await mutations.addPhoto(req.params.id, req.query, await readUpload(req)));
    })
  );
  app.put(
    `${photos}/:photoId`,
    ...write,
    handle(async (req, res) => {
      return res.json(await mutations.editPhoto(req.params.id, req.params.photoId, req.body));
    })
  );
  app.delete(
    `${photos}/:photoId`,
    ...write,
    handle(async (req, res) => {
      return res.json(await mutations.removePhoto(req.params.id, req.params.photoId, req.query.version));
    })
  );
}

module.exports = { registerBuildingListRoutes };
