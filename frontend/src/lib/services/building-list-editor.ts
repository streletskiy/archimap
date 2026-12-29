import type {
  BuildingList,
  BuildingListCategory,
  BuildingListEntry,
  BuildingListPhoto
} from '$shared/types/building-lists';
import { apiJson } from './http.js';

type BuildingRef = Pick<BuildingListEntry, 'osmType' | 'osmId' | 'buildingName'>;
type Revision = Pick<BuildingListEntry, 'id' | 'version'>;

export type CollectionEditorTarget =
  | { kind: 'category'; item?: BuildingListCategory }
  | { kind: 'list'; item?: BuildingList; categoryId?: string }
  | { kind: 'entry'; item?: BuildingListEntry; listId?: string; building?: BuildingRef };

export type PhotoDraft = BuildingListPhoto & {
  file?: File;
  savedCaption: string;
  removed: boolean;
};

const root = '/api/admin/building-lists';
const resources = { category: 'categories', list: 'lists', entry: 'entries' };

export function createCollectionDraft(target: CollectionEditorTarget) {
  const list = target.kind === 'list' ? target.item : null;
  const entry = target.kind === 'entry' ? target.item : null;
  return {
    title: target.item?.title ?? '',
    description: target.item?.description ?? '',
    categoryId: list?.categoryId ?? (target.kind === 'list' && !list ? target.categoryId : '') ?? '',
    edition: list?.edition ?? '',
    period: list?.period ?? '',
    published: list?.published ?? false,
    listId: entry?.listId ?? (target.kind === 'entry' ? target.listId : '') ?? '',
    status: entry?.status ?? 'participant',
    rank: entry?.rank ?? null,
    nomination: entry?.nomination ?? ''
  };
}

function json(method: 'POST' | 'PUT', body: object) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export async function saveCollectionItem(
  target: CollectionEditorTarget,
  draft: ReturnType<typeof createCollectionDraft>,
  { id, version }: Revision
): Promise<Revision> {
  const url = `${root}/${resources[target.kind]}`;
  const body: Record<string, unknown> = {
    title: draft.title.trim(),
    description: draft.description.trim()
  };
  if (target.kind === 'list') {
    Object.assign(body, {
      categoryId: draft.categoryId || null,
      edition: draft.edition.trim(),
      period: draft.period.trim(),
      published: draft.published
    });
  } else if (target.kind === 'entry') {
    Object.assign(body, {
      status: draft.status,
      rank: String(draft.rank ?? '').trim() ? Number(draft.rank) : null,
      nomination: draft.nomination.trim()
    });
    if (!id) {
      body.listId = draft.listId;
      body.osmType = target.building?.osmType;
      body.osmId = target.building?.osmId;
    }
  }
  const result = id
    ? await apiJson(`${url}/${id}`, json('PUT', { ...body, version }))
    : await apiJson(url, json('POST', body));
  return { id: result.id, version: result.version };
}

export async function deleteCollectionItem(
  kind: CollectionEditorTarget['kind'],
  { id, version }: Revision,
  contentRevision?: string
) {
  const query = new URLSearchParams({ version: String(version) });
  if (kind === 'list' && contentRevision) query.set('contentRevision', contentRevision);
  await apiJson(`${root}/${resources[kind]}/${id}?${query}`, { method: 'DELETE' });
}

export function changedPhoto(photo: PhotoDraft) {
  return Boolean(photo.removed || photo.file || photo.caption !== photo.savedCaption);
}

export function pendingPhotoChanges(photos: PhotoDraft[]) {
  const removed = photos.filter((photo) => photo.removed);
  const changes = photos
    .filter((photo) => !photo.removed && changedPhoto(photo))
    .map((photo) => ({ photo, replaceId: photo.file ? removed.shift()?.id : undefined }));
  // Only process standalone deletions after every upload succeeded.
  return changes.concat(removed.map((photo) => ({ photo, replaceId: undefined })));
}

export async function saveCollectionPhoto({ id, version }: Revision, photo: PhotoDraft, replaceId?: string) {
  const url = `${root}/entries/${id}/photos`;
  const caption = photo.caption.trim();
  if (photo.removed) {
    return apiJson(`${url}/${photo.id}?version=${version}`, { method: 'DELETE' });
  }
  if (!photo.file) {
    return apiJson(`${url}/${photo.id}`, json('PUT', { version, caption }));
  }
  const query = new URLSearchParams({ version: String(version), caption });
  if (replaceId) query.set('replaceId', replaceId);
  return apiJson(`${url}?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': photo.file.type || 'application/octet-stream' },
    body: photo.file
  });
}
