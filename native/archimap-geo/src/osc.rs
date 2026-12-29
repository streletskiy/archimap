//! Verify and optionally save replication gzip bytes without buffering a diff.
//! osmium remains responsible for parsing and applying the full XML document.
use crate::Result;
use flate2::bufread::MultiGzDecoder;
use memchr::memmem;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{self, BufReader, Read, Write};
use std::path::PathBuf;

const BLOCK: usize = 64 * 1024;
const HEAD: usize = 16 * 1024;
const TAIL: usize = 4096;
const ROOT: &[u8] = b"<osmChange";
const INVALID: &str = "Invalid OSM change document";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Summary {
    compressed_bytes: u64,
    uncompressed_bytes: u64,
    empty: bool,
}

// Tee the bytes as the decoder consumes them. No path is opened for reading.
struct Source<R> {
    input: R,
    file: Option<File>,
    limit: u64,
    count: u64,
}

impl<R: Read> Read for Source<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let left = self.limit - self.count;
        let size = left.saturating_add(1).min(buf.len() as u64) as usize;
        let n = self.input.read(&mut buf[..size])?;
        if n as u64 > left {
            return Err(io::Error::other("Replication response exceeds size limit"));
        }
        if let Some(file) = &mut self.file {
            file.write_all(&buf[..n])?;
        }
        self.count += n as u64;
        Ok(n)
    }
}

fn opens_root(data: &[u8]) -> bool {
    memmem::find_iter(data, ROOT).any(|start| {
        let after = &data[start + ROOT.len()..];
        after.starts_with(b"/>")
            || matches!(after.first(), Some(b' ' | b'\n' | b'\r' | b'\t' | b'>'))
    })
}

fn closes_root(data: &[u8]) -> bool {
    let tail = data[data.len().saturating_sub(TAIL)..].trim_ascii_end();
    if tail
        .strip_suffix(b">")
        .is_some_and(|s| s.trim_ascii_end().ends_with(b"</osmChange"))
    {
        return true;
    }
    // An XML comment or escaped attribute can prevent an empty proof even
    // though the document ends in a valid self-closing root.
    data.len() <= HEAD
        && tail.ends_with(b"/>")
        && memmem::rfind(data, ROOT).is_some_and(|at| {
            let tag = data[at..].trim_ascii_end();
            memchr::memchr2(b'<', b'>', &tag[ROOT.len()..tag.len() - 1]).is_none()
        })
}

// Only prove an empty root in a complete small document. Even if the XML parser
// would fold them into whitespace, comments, CDATA and entities are ambiguous.
fn proves_empty(data: &[u8]) -> bool {
    if data.len() > HEAD || data.contains(&b'&') || memmem::find(data, b"<!").is_some() {
        return false;
    }
    let Ok(text) = std::str::from_utf8(data) else {
        return false;
    };
    let Ok(doc) = roxmltree::Document::parse(text) else {
        return false;
    };
    let root = doc.root_element();
    doc.root().children().count() == 1
        && root.tag_name().name() == "osmChange"
        && root.tag_name().namespace().is_none()
        && root
            .children()
            .all(|node| node.is_text() && node.text().is_some_and(|s| s.trim_ascii().is_empty()))
}

fn validate(source: Source<impl Read>, limit: u64) -> Result<Summary> {
    // MultiGzDecoder verifies CRC, size and EOF for every member, including
    // empty members and a truncated or corrupt member after a valid document.
    let mut gzip = MultiGzDecoder::new(BufReader::with_capacity(BLOCK, source));
    let mut buf = Vec::with_capacity(BLOCK + TAIL);
    let mut total = 0;
    let mut empty = false;
    loop {
        let left = limit - total;
        let amount = left.saturating_add(1).min(BLOCK as u64);
        let n = gzip.by_ref().take(amount).read_to_end(&mut buf)? as u64;
        if n > left {
            return Err("Replication decoded response exceeds size limit".into());
        }
        // The previous suffix also catches declarations split across blocks.
        if memmem::find_iter(&buf, b"<!").any(|at| {
            buf[at..]
                .get(..9)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case(b"<!DOCTYPE"))
        }) {
            return Err(INVALID.into());
        }
        if total == 0 {
            if !opens_root(&buf[..buf.len().min(HEAD)]) {
                return Err(INVALID.into());
            }
            // read_to_end filled a whole block or reached the true gzip EOF.
            empty = proves_empty(&buf);
        }
        total += n;
        if n < amount {
            if !closes_root(&buf) {
                return Err(INVALID.into());
            }
            break;
        }
        let start = buf.len() - TAIL;
        buf.copy_within(start.., 0);
        buf.truncate(TAIL);
    }
    Ok(Summary {
        compressed_bytes: gzip.into_inner().into_inner().count,
        uncompressed_bytes: total,
        empty,
    })
}

pub fn run() -> Result<()> {
    let mut args = std::env::args_os().skip(2);
    let mut limit = || {
        args.next()
            .and_then(|v| v.to_str()?.parse::<u64>().ok())
            .filter(|n| *n > 0)
            .ok_or("expected positive compressed and decoded byte limits")
    };
    let compressed = limit()?;
    let decoded = limit()?;
    let path = args.next().map(PathBuf::from);
    if args.next().is_some() {
        return Err("unexpected validate-osc argument".into());
    }
    let source = Source {
        input: io::stdin().lock(),
        file: path.as_ref().map(File::create_new).transpose()?,
        limit: compressed,
        count: 0,
    };
    let result = validate(source, decoded).and_then(|summary| {
        let mut out = io::stdout().lock();
        serde_json::to_writer(&mut out, &summary)?;
        writeln!(out)?;
        Ok(())
    });
    if result.is_err()
        && let Some(path) = path
    {
        let _ = fs::remove_file(path);
    }
    result
}
