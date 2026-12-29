export type CollectionScope = { listId: string; categoryId: string; entryId: string; result: string };

const route = /^\/(?:app\/)?lists(?:\/(category\/)?([\w-]+))?\/?$/;

export function readCollectionLocation(url: URL): CollectionScope | null {
  const path = route.exec(url.pathname);
  const params = url.searchParams;
  // A direct path takes precedence over query links from older map views.
  const listId = (path?.[2] ? (!path[1] && path[2]) : params.get('list')) || '';
  const categoryId = (path?.[2] ? (path[1] && path[2]) : (!listId && params.get('category'))) || '';
  if (!path && !listId && !categoryId) return null;
  return { listId, categoryId, entryId: params.get('entry') || '', result: params.get('result') || '' };
}

export function collectionLocation(current: URL, scope: CollectionScope | null, share = false) {
  const url = share ? new URL(current.origin) : new URL(current);
  const prefix = /^\/app(?:\/|$)/.test(url.pathname) ? '/app' : '';
  url.searchParams.delete('list');
  url.searchParams.delete('category');
  url.searchParams.delete('entry');
  url.searchParams.delete('result');
  if (!scope) {
    if (route.test(url.pathname)) url.pathname = prefix || '/';
    return url;
  }
  const { listId, categoryId, entryId, result } = scope;
  url.pathname = prefix + '/lists';
  // Never turn untrusted query values (including '..') into path segments.
  if (listId || categoryId) {
    const id = listId || categoryId;
    if (/^[\w-]+$/.test(id)) url.pathname += (listId ? '/' : '/category/') + id;
    else url.searchParams.set(listId ? 'list' : 'category', id);
    if (entryId) url.searchParams.set('entry', entryId);
    if (result) url.searchParams.set('result', result);
  }
  return url;
}
