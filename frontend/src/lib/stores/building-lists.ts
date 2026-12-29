import { derived, get, writable } from 'svelte/store';
import type { BuildingListCatalog, BuildingListEntry } from '$shared/types/building-lists';
import type { CollectionEditorTarget } from '../services/building-list-editor.js';
import { entriesForScope, fetchBuildingLists, groupEntries, resultKey } from '../services/building-lists.js';
import { session } from './auth.js';
import { collectionLocation, readCollectionLocation } from '../services/collection-location.js';

const empty: BuildingListCatalog = { categories: [], lists: [], entries: [] };
const home = { listId: '', categoryId: '', entryId: '', result: '' };
type Scope = Partial<typeof home>;

export const catalog = writable(empty);
export const hasPublishedBuildingLists = writable<boolean | null>(null);
export const collectionLoading = writable(false);
export const collectionError = writable(false);
export const collectionsOpen = writable(false);
export const collectionsCollapsed = writable(false);
export const collectionPicking = writable(false);
export const collectionScope = writable(home);
export const collectionEditor = writable<CollectionEditorTarget | null>(null);
export const collectionFit = writable(0);
export const scopedEntries = derived([catalog, collectionScope], ([data, scope]) =>
  entriesForScope(data, scope.listId, scope.categoryId)
);
export const collectionGroups = derived([scopedEntries, collectionScope], ([entries, {result}]) =>
  groupEntries(result ? entries.filter(e => resultKey(e) === result) : entries)
);

let pending: AbortController | null = null;
let loadedAt = 0;
let currentIdentity = '';
session.subscribe(s => {
  const identity = s.user?.isAdmin ? 'admin:' + s.user.id : 'public';
  if (identity === currentIdentity) return;
  currentIdentity = identity;
  pending?.abort();
  pending = null;
  loadedAt = 0;
  collectionPicking.set(false);
  collectionLoading.set(false);
  collectionError.set(false);
  collectionEditor.set(null);
  catalog.set(empty);
});

export async function loadCollections(force = false) {
  const auth = get(session);
  if (auth.loading || (!force && (Date.now() - loadedAt < 60000 || pending))) return;
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  collectionLoading.set(true);
  collectionError.set(false);
  try {
    const data = await fetchBuildingLists(Boolean(auth.user?.isAdmin), controller.signal);
    if (pending !== controller) return;
    loadedAt = Date.now();
    hasPublishedBuildingLists.set(data.lists.some(list => list.published));
    catalog.set(data);
    return data;
  } catch {
    if (pending === controller) {
      loadedAt = 0;
      catalog.set(empty);
      collectionError.set(true);
    }
  } finally {
    if (pending === controller) {
      pending = null;
      collectionLoading.set(false);
    }
  }
}

function syncUrl(scope: typeof home | null) {
  const url = collectionLocation(new URL(window.location.href), scope);
  window.history.replaceState(window.history.state, '', url);
}

export function showCollections(next: Scope = {}, fit = true) {
  if (get(collectionEditor)) return;
  collectionPicking.set(false);
  const scope = { ...home, ...next };
  collectionScope.set(scope);
  collectionsOpen.set(true);
  collectionsCollapsed.set(false);
  syncUrl(scope);
  if (fit) collectionFit.update(n => n + 1);
}

export function showEntry(entry: BuildingListEntry) {
  showCollections({ ...get(collectionScope), entryId: entry.id });
}

export function closeCollections(clearUrl = true) {
  collectionPicking.set(false);
  collectionEditor.set(null);
  collectionScope.set(home);
  collectionsOpen.set(false);
  collectionsCollapsed.set(false);
  if (clearUrl) syncUrl(null);
}

export function restoreCollections() {
  const scope = readCollectionLocation(new URL(window.location.href));
  if (scope) showCollections(scope);
  else if (get(collectionsOpen) && !get(collectionEditor)) closeCollections(false);
}
