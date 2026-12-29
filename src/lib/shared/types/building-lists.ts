import type { KnownOsmElementType } from './common';

export type BuildingListStatus = 'participant' | 'nominee' | 'winner';

export interface BuildingListCategory {
  id: string;
  version: number;
  title: string;
  description: string;
}

export interface BuildingList {
  id: string;
  version: number;
  /** Admin catalog only. Confirms the entries and photos reviewed before cascading deletion. */
  contentRevision?: string;
  categoryId: string | null;
  title: string;
  description: string;
  edition: string;
  period: string;
  published: boolean;
}

export interface BuildingListPhoto {
  id: string;
  url: string;
  caption: string;
}

export interface BuildingListEntry {
  id: string;
  version: number;
  listId: string;
  osmType: KnownOsmElementType;
  osmId: number;
  title: string;
  description: string;
  status: BuildingListStatus;
  rank: number | null;
  nomination: string;
  photos: BuildingListPhoto[];
  buildingName: string;
  available: boolean;
  lon: number | null;
  lat: number | null;
}

export interface BuildingListCatalog {
  categories: BuildingListCategory[];
  lists: BuildingList[];
  entries: BuildingListEntry[];
}

export interface BuildingListMutation {
  id: string;
  version: number;
  photoId?: string;
}
