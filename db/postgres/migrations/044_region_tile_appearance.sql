-- Appearance-only changes must invalidate the same tiles as geometry or height
-- changes. Retain the identity and malformed-input behaviour from migration 035.
CREATE OR REPLACE FUNCTION osm.region_tile_tag_inputs(tags_text TEXT)
RETURNS JSONB LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE tags JSONB;
BEGIN
  tags := COALESCE(tags_text::jsonb, '{}'::jsonb);
  RETURN jsonb_build_array(
    tags -> 'building', tags -> 'building:part', tags -> 'building_part',
    tags -> 'building:levels', tags -> 'levels',
    tags -> 'building:height', tags -> 'height',
    tags -> 'building:min_level', tags -> 'min_level',
    tags -> 'building:min_height', tags -> 'min_height',
    tags -> 'building:colour', tags -> 'building:color', tags -> 'colour',
    tags -> 'roof:shape', tags -> 'building:roof:shape',
    tags -> 'roof:colour', tags -> 'roof:color', tags -> 'roof:height',
    tags -> 'roof:angle', tags -> 'roof:direction', tags -> 'roof:orientation',
    POSITION('"building"' IN COALESCE(tags_text, '')) > 0,
    POSITION('"building:part"' IN COALESCE(tags_text, '')) > 0,
    POSITION('"building_part"' IN COALESCE(tags_text, '')) > 0
  );
EXCEPTION WHEN invalid_text_representation THEN
  RETURN jsonb_build_array(tags_text);
END;
$$;
