import type { BuildingList, BuildingListCatalog, BuildingListEntry } from '$shared/types/building-lists';
import { apiJson } from './http.js';

export async function fetchBuildingLists(admin: boolean, signal: AbortSignal): Promise<BuildingListCatalog> {
  const data = await apiJson(admin ? '/api/admin/building-lists' : '/api/building-lists', { signal, cache: 'no-store' });
  if (![data.categories, data.lists, data.entries].every(Array.isArray)) throw new Error('Invalid building lists');
  return data as BuildingListCatalog;
}

export function listLabel(list: BuildingList) {
  return [list.title, list.edition, list.period].filter(Boolean).join(' · ');
}

export function buildingKey(item: Pick<BuildingListEntry, 'osmType' | 'osmId'>) {
  return `${item.osmType}/${item.osmId}`;
}

export function entryTitle(entry: BuildingListEntry) {
  return entry.title || entry.buildingName || buildingKey(entry);
}

export function hasPosition(entry: BuildingListEntry) {
  return entry.available && Number.isFinite(entry.lon) && Number.isFinite(entry.lat)
    && Math.abs(entry.lon) <= 180 && Math.abs(entry.lat) <= 90;
}

// Numbered prizes take precedence over unranked nominations. An unnumbered
// winner shares first place in the ordering, but keeps a distinct symbol.
export function resultOrder(entry: BuildingListEntry) {
  return entry.rank ?? ({winner: 1, nominee: 10000, participant: 10001})[entry.status];
}

export function resultKey(entry: BuildingListEntry) {
  return entry.rank ? 'rank-' + entry.rank : entry.status;
}

export function resultLabel(entry: BuildingListEntry, t) {
  if (entry.rank) return t('collections.place', { rank: entry.rank });
  if (entry.status === 'winner') return t('collections.winner');
  if (entry.status === 'nominee') return t('collections.nominee');
  return t('collections.participant');
}

export function resultColor(entry: BuildingListEntry) {
  if (entry.rank === 1 || (!entry.rank && entry.status === 'winner')) return '#ffc833';
  if (entry.rank === 2) return '#a9bfd5';
  if (entry.rank === 3) return '#ef925e';
  if (entry.rank) return `hsl(${(entry.rank * 137 + 37) % 360} 65% 72%)`;
  return entry.status === 'nominee' ? '#95a5ff' : '#55d6b7';
}

export function groupEntries(entries: BuildingListEntry[]) {
  const groups = new Map<string, BuildingListEntry[]>();
  for (const entry of entries) {
    const key = buildingKey(entry);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups.values()];
}

export function entriesForScope(data: BuildingListCatalog, listId: string, categoryId: string) {
  if (!listId && !categoryId) return [];
  const lists = new Set(data.lists.filter(list => listId ? list.id === listId : list.categoryId === categoryId).map(list => list.id));
  return data.entries.filter(entry => lists.has(entry.listId)).sort((a, b) =>
    resultOrder(a) - resultOrder(b) || entryTitle(a).localeCompare(entryTitle(b)) || a.id.localeCompare(b.id)
  );
}
