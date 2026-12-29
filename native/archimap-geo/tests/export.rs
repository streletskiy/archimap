use geos::{Geom, Geometry};
use serde_json::Value;
use std::io::Write;
use std::process::{Command, Output, Stdio};

const STYLE: &str = r##"{"floor":3,"level":3.2,"fallback_levels":1,"light":"#d3d3d1","dark":"#64748b","colors":{"red":"#ff0000"},"shapes":["hipped"]}"##;
const ID: i64 = 9876543210;

fn packet(fields: &[&[u8]]) -> Vec<u8> {
    let mut b = b"PGCOPY\n\xff\r\n\0\0\0\0\0\0\0\0\0".to_vec();
    b.extend((fields.len() as i16).to_be_bytes());
    for bytes in fields {
        b.extend((bytes.len() as i32).to_be_bytes());
        b.extend(*bytes);
    }
    b.extend((-1i16).to_be_bytes());
    b
}

fn run(stage: &str, data: &[u8]) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_archimap-geo"))
        .arg(stage)
        .env("ARCHIMAP_GEO_STYLE", STYLE)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(data).unwrap();
    child.wait_with_output().unwrap()
}

fn building() -> Vec<u8> {
    packet(&[b"relation",&ID.to_be_bytes(),br#"{"building:part":"yes","building:min_level":"2","building:levels":"3,5","roof:height":"1,4 metres"}"#,
    br#"{"building:colour":"red","roof:shape":"hipped","roof:direction":"nw","height":"60","roof:angle":"20"}"#,b"building_part",
    br#"{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}"#,&0f64.to_be_bytes(), &0f64.to_be_bytes(),&1f64.to_be_bytes(),&1f64.to_be_bytes(),&0i32.to_be_bytes()])
}

#[test]
fn binary_copy_preserves_osm_ids_floor_filters_and_parent_appearance() {
    let out = run("base", &building());
    assert!(out.status.success());
    let f: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(f["id"], ID * 2 + 1);
    let p = &f["properties"];
    assert_eq!(p["render_height_m"], 11.2);
    assert_eq!(p["render_min_height_m"], 6.4);
    assert_eq!(p["filter_levels"], "3,5");
    assert_eq!(p["filter_levels_num"], 3.5);
    assert_eq!(p["render_roof_color"], "#d3d3d1");
    assert_eq!(p["render_roof_direction"], "NW");
    assert_eq!(p["render_roof_angle"], 20);
    assert_eq!(p["render_roof_height_m"], 1.4);
    assert_eq!(p["render_facade_color"], "#ff0000");
    let summary: Value = serde_json::from_slice(&out.stderr).unwrap();
    assert_eq!(summary["importedFeatureCount"], 1);
    assert_eq!(summary["bounds"]["east"], 1.0);
    assert!(summary["geosVersion"].as_str().is_some());
}

#[test]
fn invalid_or_truncated_copy_fails() {
    let mut input = building();
    input.pop();
    assert!(!run("base", &input).status.success());
    assert!(!run("base", b"").status.success());
    assert!(!run("remainders", &building()).status.success());
}

fn remainder(parts: &str) -> Output {
    let wkb = |wkt| Geometry::new_from_wkt(wkt).unwrap().to_wkb().unwrap();
    let base = wkb("MULTIPOLYGON(((0 0,10 0,10 10,0 10,0 0)))");
    run(
        "remainders",
        &packet(&[
            b"way",
            &ID.to_be_bytes(),
            br#"{"building":"yes","roof:shape":"hipped"}"#,
            &base,
            &wkb(parts),
        ]),
    )
}

#[test]
fn union_overlapping_parts_preserves_holes_and_excludes_fully_covered_parents() {
    let out = remainder(
        "GEOMETRYCOLLECTION(POLYGON((1 1,4 1,4 4,1 4,1 1)),POLYGON((2 2,5 2,5 5,2 5,2 2)))",
    );
    assert!(out.status.success());
    let f: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(f["id"], ID * 2);
    assert_eq!(f["properties"]["feature_kind"], "building_remainder");
    assert!(f["properties"].get("render_roof_shape").is_none());
    let g = Geometry::new_from_geojson(&f["geometry"].to_string()).unwrap();
    assert_eq!(g.area().unwrap(), 86.0);
    assert_eq!(
        g.get_geometry_n(0)
            .unwrap()
            .get_num_interior_rings()
            .unwrap(),
        1
    );
    let full = remainder("POLYGON((0 0,10 0,10 10,0 10,0 0))");
    assert!(full.status.success());
    assert!(full.stdout.is_empty());
    let summary: Value = serde_json::from_slice(&full.stderr).unwrap();
    assert_eq!(summary["inputRows"], 1);
    assert_eq!(summary["importedFeatureCount"], 0);
}
