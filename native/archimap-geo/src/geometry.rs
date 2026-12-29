//! Match ST_Multi(ST_CollectionExtract(ST_Difference(base, ST_UnaryUnion(parts)), 3)).
//! Input is WKB, without the coordinate rounding of the display GeoJSON.
use crate::Result;
use geos::{Geom, Geometry, GeometryTypes};

fn ring(g: &impl Geom) -> Result<Vec<[f64; 2]>> {
    let seq = g.get_coord_seq()?;
    let round = |n: f64| (n * 1e9).round_ties_even() / 1e9;
    (0..seq.size()?)
        .map(|i| Ok([round(seq.get_x(i)?), round(seq.get_y(i)?)]))
        .collect()
}

type Polygon = Vec<Vec<[f64; 2]>>;

fn collect(g: &impl Geom, polygons: &mut Vec<Polygon>) -> Result<()> {
    if g.is_empty()? {
        return Ok(());
    }
    match g.geometry_type()? {
        GeometryTypes::Polygon => {
            let mut polygon = vec![ring(&g.get_exterior_ring()?)?];
            for i in 0..g.get_num_interior_rings()? {
                polygon.push(ring(&g.get_interior_ring_n(i)?)?);
            }
            polygons.push(polygon);
        }
        GeometryTypes::MultiPolygon | GeometryTypes::GeometryCollection => {
            for i in 0..g.get_num_geometries()? {
                collect(&g.get_geometry_n(i)?, polygons)?;
            }
        }
        // Polygon overlays can leave isolated lines or points.
        _ => {}
    }
    Ok(())
}

pub fn remainder(base: &[u8], parts: &[u8]) -> Result<Option<Vec<u8>>> {
    let footprint = Geometry::new_from_wkb(base)?;
    let mask = Geometry::new_from_wkb(parts)?.unary_union()?;
    let difference = footprint.difference(&mask)?;
    let mut polygons = Vec::new();
    collect(&difference, &mut polygons)?;
    if polygons.is_empty() {
        return Ok(None);
    }
    let mut geojson = br#"{"type":"MultiPolygon","coordinates":"#.to_vec();
    serde_json::to_writer(&mut geojson, &polygons)?;
    geojson.push(b'}');
    Ok(Some(geojson))
}
