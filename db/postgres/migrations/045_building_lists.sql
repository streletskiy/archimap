CREATE TABLE IF NOT EXISTS public.building_list_categories (
  id TEXT PRIMARY KEY NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  title_key TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.building_lists (
  id TEXT PRIMARY KEY NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  category_id TEXT REFERENCES public.building_list_categories(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  identity_key TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  edition TEXT NOT NULL DEFAULT '',
  period TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_building_lists_category ON public.building_lists (category_id);

-- OSM contours are replaced during import. Retain the editorial content if a contour disappears.
CREATE TABLE IF NOT EXISTS public.building_list_entries (
  id TEXT PRIMARY KEY NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  list_id TEXT NOT NULL REFERENCES public.building_lists(id) ON DELETE CASCADE,
  osm_type TEXT NOT NULL CHECK (osm_type IN ('way', 'relation')),
  osm_id BIGINT NOT NULL CHECK (osm_id > 0),
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'participant' CHECK (status IN ('participant', 'nominee', 'winner')),
  rank INTEGER CHECK (rank BETWEEN 1 AND 9999),
  nomination TEXT NOT NULL DEFAULT '',
  UNIQUE (list_id, osm_type, osm_id)
);

CREATE TABLE IF NOT EXISTS public.building_list_photos (
  id TEXT PRIMARY KEY NOT NULL,
  entry_id TEXT NOT NULL REFERENCES public.building_list_entries(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  image BYTEA NOT NULL,
  thumbnail BYTEA NOT NULL,
  UNIQUE (entry_id, position)
);
