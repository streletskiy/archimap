//! Mirrors the building height, appearance and floor filter rules of the web client.
//! The caller supplies the shared palette, shape allowlist and scale constants.
use crate::Result;
use serde::Deserialize;
use serde_json::Value;
use std::{
    borrow::Cow,
    collections::{HashMap, HashSet},
    io::Write,
};

#[derive(Deserialize)]
pub struct Style {
    pub colors: HashMap<String, String>,
    pub shapes: HashSet<String>,
    pub light: String,
    pub dark: String,
    pub floor: f64,
    pub level: f64,
    pub fallback_levels: f64,
}

fn number(n: f64) -> String {
    ryu_js::Buffer::new().format(n).to_owned()
}

fn text(v: &Value) -> Cow<'_, str> {
    match v {
        Value::String(s) => s.as_str().into(),
        Value::Bool(b) => b.to_string().into(),
        Value::Number(n) => number(n.as_f64().unwrap_or_default()).into(),
        Value::Array(values) => values.iter().map(text).collect::<Vec<_>>().join(",").into(),
        Value::Object(_) => "[object Object]".into(),
        Value::Null => "".into(),
    }
}

fn first<'a>(tags: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    keys.iter()
        .find_map(|k| tags.get(*k).filter(|v| !v.is_null()))
}

fn normalized(value: Option<&Value>) -> String {
    value
        .map(|v| text(v).trim().to_lowercase())
        .unwrap_or_default()
}

fn tag_number(value: &str) -> Option<f64> {
    // OSM heights may contain units, multiple levels or a comma decimal.
    let value = value.replacen(',', ".", 1);
    let bytes = value.as_bytes();
    let digit = bytes.iter().position(u8::is_ascii_digit)?;
    let start = if digit > 0 && bytes[digit - 1] == b'-' {
        digit - 1
    } else {
        digit
    };
    let mut end = digit;
    while bytes.get(end).is_some_and(u8::is_ascii_digit) {
        end += 1
    }
    if bytes.get(end) == Some(&b'.') && bytes.get(end + 1).is_some_and(u8::is_ascii_digit) {
        end += 1;
        while bytes.get(end).is_some_and(u8::is_ascii_digit) {
            end += 1
        }
    }
    value[start..end]
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite())
}

fn decimal(s: &str) -> bool {
    let digits = |v: &str| !v.is_empty() && v.bytes().all(|b| b.is_ascii_digit());
    s.split_once('.')
        .map_or_else(|| digits(s), |(a, b)| digits(a) && digits(b))
}

fn metres(value: &str) -> f64 {
    let value = value.trim();
    let n = value
        .find(|ch: char| !ch.is_ascii_digit() && ch != '.' && ch != ',')
        .unwrap_or(value.len());
    let amount = value[..n].replacen(',', ".", 1);
    if !matches!(
        value[n..].trim().to_ascii_lowercase().as_str(),
        "" | "m" | "metre" | "metres" | "meter" | "meters"
    ) || !decimal(&amount)
    {
        return 0.0;
    }
    amount
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite())
        .unwrap_or_default()
}

fn numeric(tags: &Value, keys: &[&str]) -> Option<f64> {
    keys.iter()
        .find_map(|key| tag_number(&text(tags.get(*key)?)))
}

fn round_m(n: f64) -> f64 {
    if n.is_finite() {
        (n * 100.0).round() / 100.0
    } else {
        0.0
    }
}

struct Dimensions {
    top: f64,
    base: f64,
    height: f64,
    levels: String,
}

fn dimensions(tags: &Value, style: &Style) -> Dimensions {
    let level_keys = ["building:levels", "levels"];
    let floors = numeric(tags, &level_keys);
    let height = numeric(tags, &["building:height", "height"]).unwrap_or_default();
    let min_level = numeric(tags, &["building:min_level", "min_level"]).unwrap_or_default();
    let min_height = numeric(tags, &["building:min_height", "min_height"]).unwrap_or_default();
    let base = (min_level * style.level).max(min_height).max(0.0);
    let top = if height > base {
        height
    } else {
        floors.unwrap_or_default() * style.level
    };
    let top = if top > base {
        top
    } else {
        base + style.fallback_levels * style.level
    };
    let levels = floors
        .filter(|f| f.fract() == 0.0 && (0.0..=300.0).contains(f))
        .or_else(|| {
            (height > base)
                .then(|| ((height - base) / style.level).round().max(1.0))
                .filter(|n| *n <= 300.0)
        })
        .map(number)
        .unwrap_or_else(|| normalized(first(tags, &level_keys)));
    Dimensions {
        top: round_m(top),
        base: round_m(base),
        height,
        levels,
    }
}

fn property(out: &mut impl Write, key: &str, value: &str) -> Result<()> {
    write!(out, "\"{key}\":")?;
    serde_json::to_writer(&mut *out, value)?;
    out.write_all(b",")?;
    Ok(())
}

impl Style {
    fn color(&self, value: Option<&Value>) -> Option<String> {
        let c = normalized(value);
        if matches!(c.len(), 4 | 7)
            && c.starts_with('#')
            && c.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        {
            Some(c)
        } else {
            self.colors.get(&c).cloned()
        }
    }

    fn appearance(
        &self,
        out: &mut impl Write,
        tags: &Value,
        parent: &Value,
        d: &Dimensions,
        hide: bool,
    ) -> Result<()> {
        let color = |keys: &[&str]| self.color(first(tags, keys).or_else(|| first(parent, keys)));
        if let Some(c) = color(&["building:colour", "building:color", "colour"]) {
            property(out, "render_facade_color", &c)?
        }
        if hide || d.top <= d.base {
            return Ok(());
        }
        let roof = color(&[
            "roof:colour",
            "roof:color",
            "building:roof:colour",
            "building:roof:color",
        ]);
        let shape_keys = ["roof:shape", "building:roof:shape", "building:shape"];
        let own = normalized(first(tags, &shape_keys));
        let inherited = own.is_empty();
        let shape = if inherited {
            normalized(first(parent, &shape_keys))
        } else {
            own
        };
        let height = metres(&text(&tags["roof:height"]));
        let explicit = d.height > d.base;
        if !self.shapes.contains(&shape.replace('-', "_"))
            || height > 500.0
            || (explicit && height > d.top - d.base)
        {
            if let Some(c) = roof {
                property(out, "render_roof_color", &c)?
            }
            return Ok(());
        }
        property(
            out,
            "render_roof_color",
            roof.as_deref().unwrap_or(&self.light),
        )?;
        property(
            out,
            "render_roof_dark_color",
            roof.as_deref().unwrap_or(&self.dark),
        )?;
        property(out, "render_roof_shape", &shape)?;
        if explicit || height > 0.0 {
            write!(
                out,
                "\"render_roof_top_m\":{},",
                number(if explicit { d.top } else { d.top + height })
            )?;
        } else {
            write!(
                out,
                "\"render_roof_floors\":{},",
                number(d.top / self.floor)
            )?;
        }
        if height > 0.0 {
            write!(out, "\"render_roof_height_m\":{},", number(height))?;
        }
        let value = |k: &str| {
            if tags[k].is_null() && inherited {
                &parent[k]
            } else {
                &tags[k]
            }
        };
        if let Ok(angle) = text(value("roof:angle")).trim().parse::<f64>()
            && angle > 0.0
            && angle < 90.0
        {
            write!(out, "\"render_roof_angle\":{},", number(angle))?;
        }
        let dir = text(value("roof:direction")).trim().to_uppercase();
        if ((1..=3).contains(&dir.len()) && dir.bytes().all(|b| b"NSEW".contains(&b)))
            || (decimal(&dir) && dir.split('.').next().unwrap_or_default().len() <= 3)
        {
            property(out, "render_roof_direction", &dir)?;
        }
        if let Some(orientation @ ("along" | "across")) = value("roof:orientation").as_str() {
            property(out, "render_roof_orientation", orientation)?;
        }
        Ok(())
    }

    pub fn write(
        &self,
        out: &mut impl Write,
        tags: &[u8],
        parent: &[u8],
        hidden: bool,
        remainder: bool,
    ) -> Result<()> {
        let tags = serde_json::from_slice(tags).unwrap_or(Value::Null);
        let parent = if parent.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(parent).unwrap_or(Value::Null)
        };
        let d = dimensions(&tags, self);
        out.write_all(b"\"filter_schema\":1,")?;
        property(out, "filter_levels", &d.levels)?;
        let raw = d.levels.replacen(',', ".", 1);
        let val = raw
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite() && decimal(raw.strip_prefix('-').unwrap_or(&raw)));
        write!(
            out,
            "\"filter_levels_num\":{},",
            val.map(number).as_deref().unwrap_or("null")
        )?;
        self.appearance(out, &tags, &parent, &d, hidden || remainder)?;
        write!(
            out,
            "\"render_height_m\":{},\"render_min_height_m\":{},\"render_hide_base_when_parts\":{}",
            number(d.top),
            number(d.base),
            u8::from(hidden)
        )?;
        Ok(())
    }
}
