//! PostgreSQL COPY BINARY in, one GeoJSON Feature per output line.
//! Only the current source row (including its parts) and I/O buffers stay live.
mod geometry;
mod osc;
mod properties;
use properties::Style;
use serde::Serialize;
use std::io::{self, BufReader, BufWriter, Read, Write};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Summary {
    geos_version: Option<String>,
    input_rows: u64,
    imported_feature_count: u64,
    covered: u64,
    bounds: Option<Bounds>,
}

#[derive(Serialize)]
struct Bounds {
    west: f64,
    south: f64,
    east: f64,
    north: f64,
}

fn bytes<const N: usize>(r: &mut impl Read) -> io::Result<[u8; N]> {
    let mut b = [0; N];
    r.read_exact(&mut b)?;
    Ok(b)
}

fn row(input: &mut impl Read, fields: &mut [Vec<u8>]) -> Result<bool> {
    let count = i16::from_be_bytes(bytes(input)?);
    if count == -1 {
        return Ok(false);
    }
    if count as usize != fields.len() {
        return Err("unexpected COPY column count".into());
    }
    for buf in fields {
        let n = i32::from_be_bytes(bytes(input)?);
        if n < -1 {
            return Err("invalid COPY field".into());
        }
        buf.clear();
        if n <= 0 {
            continue;
        }
        input.take(n as u64).read_to_end(buf)?;
        if buf.len() != n as usize {
            return Err("truncated COPY field".into());
        }
    }
    Ok(true)
}

impl Summary {
    fn extend(&mut self, fields: &[Vec<u8>]) -> Result<()> {
        let read = |b: &[u8]| -> Result<f64> { Ok(f64::from_be_bytes(b.try_into()?)) };
        let west = read(&fields[6])?;
        let south = read(&fields[7])?;
        let east = read(&fields[8])?;
        let north = read(&fields[9])?;
        if ![west, south, east, north].iter().all(|n| n.is_finite()) || west > east || south > north
        {
            return Err("invalid bounds".into());
        }
        let b = self.bounds.get_or_insert(Bounds {
            west,
            south,
            east,
            north,
        });
        b.west = b.west.min(west);
        b.south = b.south.min(south);
        b.east = b.east.max(east);
        b.north = b.north.max(north);
        Ok(())
    }
}

fn export(
    input: &mut impl Read,
    out: &mut impl Write,
    style: &Style,
    remainders: bool,
) -> Result<Summary> {
    if &bytes::<11>(input)? != b"PGCOPY\n\xff\r\n\0" || bytes::<8>(input)? != [0; 8] {
        return Err("unsupported COPY header".into());
    }
    let mut fields = vec![Vec::<u8>::new(); if remainders { 5 } else { 11 }];
    let mut summary = Summary {
        geos_version: geos::version().ok(),
        ..Summary::default()
    };
    while row(input, &mut fields)? {
        summary.input_rows += 1;
        let osm_type = match fields[0].as_slice() {
            b"way" => "way",
            b"relation" => "relation",
            _ => return Err("invalid OSM type".into()),
        };
        let osm_id = i64::from_be_bytes(fields[1].as_slice().try_into()?);
        if !(1..=(1_i64 << 52) - 1).contains(&osm_id) {
            return Err("invalid OSM id".into());
        }
        let id = osm_id * 2 + i64::from(osm_type == "relation");
        let computed;
        let (kind, geometry, parent, hidden) = if remainders {
            let Some(remainder) = geometry::remainder(&fields[3], &fields[4])? else {
                continue;
            };
            computed = remainder;
            ("building_remainder", computed.as_slice(), &[][..], false)
        } else {
            summary.extend(&fields)?;
            let kind = match fields[4].as_slice() {
                b"building" => "building",
                b"building_part" => "building_part",
                b"building_remainder" => "building_remainder",
                _ => return Err("invalid feature kind".into()),
            };
            let hidden = i32::from_be_bytes(fields[10].as_slice().try_into()?) != 0;
            summary.covered += u64::from(hidden);
            // The sixth column is already formatted by ST_AsGeoJSON.
            (kind, fields[5].as_slice(), fields[3].as_slice(), hidden)
        };
        if geometry.first() != Some(&b'{') || geometry.last() != Some(&b'}') {
            return Err("missing geometry".into());
        }
        write!(
            out,
            r#"{{"type":"Feature","id":{id},"properties":{{"osm_type":"{osm_type}","osm_key":"{osm_type}/{osm_id}","osm_id":{osm_id},"feature_kind":"{kind}","#
        )?;
        style.write(
            out,
            &fields[2],
            parent,
            hidden,
            kind == "building_remainder",
        )?;
        out.write_all(br#"},"geometry":"#)?;
        out.write_all(geometry)?;
        out.write_all(b"}\n")?;
        summary.imported_feature_count += 1;
    }
    if input.read(&mut [0])? != 0 {
        return Err("trailing bytes after COPY trailer".into());
    }
    out.flush()?;
    Ok(summary)
}

fn run() -> Result<()> {
    let remainders = match std::env::args().nth(1).as_deref() {
        Some("--version") => {
            println!(
                "archimap-geo {} (GEOS {})",
                env!("CARGO_PKG_VERSION"),
                geos::version()?
            );
            return Ok(());
        }
        Some("base") => false,
        Some("remainders") => true,
        Some("validate-osc") => return osc::run(),
        _ => return Err("expected base, remainders or validate-osc".into()),
    };
    let style: Style = serde_json::from_str(&std::env::var("ARCHIMAP_GEO_STYLE")?)?;
    let mut input = BufReader::with_capacity(128 * 1024, io::stdin().lock());
    let mut output = BufWriter::with_capacity(256 * 1024, io::stdout().lock());
    let summary = export(&mut input, &mut output, &style, remainders)?;
    eprintln!("{}", serde_json::to_string(&summary)?);
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        eprintln!("archimap-geo: {e}");
        std::process::exit(1)
    }
}
