use flate2::{Compression, write::GzEncoder};
use serde_json::{Value, json};
use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};

fn gzip(xml: &[u8]) -> Vec<u8> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(xml).unwrap();
    encoder.finish().unwrap()
}

fn run(data: &[u8], compressed: usize, decoded: usize, save: Option<&Path>) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_archimap-geo"));
    command
        .arg("validate-osc")
        .arg(compressed.to_string())
        .arg(decoded.to_string());
    if let Some(path) = save {
        command.arg(path);
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let _ = child.stdin.take().unwrap().write_all(data);
    child.wait_with_output().unwrap()
}

fn summary(output: Output) -> Value {
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(output.stderr.is_empty());
    serde_json::from_slice(&output.stdout).unwrap()
}

fn rejected(output: Output) {
    assert!(!output.status.success());
    assert!(output.stdout.is_empty());
}

#[test]
fn empty_proof_requires_a_complete_bounded_root_without_changes_or_extra_markup() {
    for (xml, empty) in [
        ("<osmChange/>", true),
        (
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<osmChange version=\"0.6\" generator=\"fixture\" />",
            true,
        ),
        ("<osmChange version=\"0.6\">\n </osmChange>", true),
        ("<!-- note --><osmChange/>", false),
        ("<osmChange><!-- note --></osmChange>", false),
        ("<osmChange><![CDATA[ ]]></osmChange>", false),
        ("<osmChange>&#32;</osmChange>", false),
        ("<osmChange><modify/></osmChange>", false),
        (
            "<osmChange><create><node id=\"8\"/></create></osmChange>",
            false,
        ),
        ("<osmChange generator=\"a &amp; b\"/>", false),
        ("<osmChange xmlns=\"urn:test\"/>", false),
    ] {
        let data = gzip(xml.as_bytes());
        assert_eq!(
            summary(run(&data, data.len(), xml.len(), None))["empty"],
            empty,
            "{xml}"
        );
    }
    for size in [16384, 16385, 65536, 65537, 131072] {
        let doc = format!(
            "<osmChange>{}</osmChange>",
            " ".repeat(size - "<osmChange></osmChange>".len())
        );
        let data = gzip(doc.as_bytes());
        assert_eq!(
            summary(run(&data, data.len(), size, None))["empty"],
            size == 16384
        );
    }
}

#[test]
fn verifies_every_member_and_bytes_at_exact_limits() {
    let xml = b"<osmChange><modify><way id=\"123\"/></modify></osmChange>";
    let data = [gzip(&xml[..6]), gzip(b""), gzip(&xml[6..])].concat();
    assert_eq!(
        summary(run(&data, data.len(), xml.len(), None)),
        json!({
            "compressedBytes":data.len(),"uncompressedBytes":xml.len(),"empty":false
        })
    );
    rejected(run(&data, data.len() - 1, xml.len(), None));
    rejected(run(&data, data.len(), xml.len() - 1, None));
    let large = gzip(format!("<osmChange>{}</osmChange>", "x".repeat(4 * 1024 * 1024)).as_bytes());
    rejected(run(&large, large.len(), 65536, None));
}

#[test]
fn rejects_corrupt_truncated_or_non_xml_input_and_split_doctypes() {
    let valid = gzip(b"<osmChange/>");
    let mut corrupt = valid.clone();
    corrupt[valid.len() - 8] ^= 1;
    let mut first = b"<osmChange>".to_vec();
    first.resize(65536 - 3, b' ');
    first.extend_from_slice(b"<!d");
    for data in [
        vec![],
        b"not gzip".to_vec(),
        gzip(b""),
        gzip(b"<osm/>"),
        gzip(b"<osmChange>"),
        gzip(b"<osmChanges/>"),
        gzip(b"<!DOCTYPE x><osmChange/>"),
        [gzip(&first), gzip(b"OcTyPe x></osmChange>")].concat(),
        valid[..valid.len() - 1].to_vec(),
        corrupt.clone(),
        [valid.as_slice(), &corrupt].concat(),
        [valid.as_slice(), &valid[..6]].concat(),
        [valid.as_slice(), b"garbage"].concat(),
    ] {
        rejected(run(&data, 1024 * 1024, 1024 * 1024, None));
    }
}

#[test]
fn saves_original_bytes_exclusively_and_removes_failed_writes() {
    let path = std::env::temp_dir().join(format!("archimap-{}.osc.gz", std::process::id()));
    let data = [gzip(b"<osm"), gzip(b"Change/>")].concat();
    rejected(run(&data, data.len(), 5, Some(&path)));
    assert!(!path.exists());
    assert_eq!(
        summary(run(&data, data.len(), 1024, Some(&path)))["empty"],
        true
    );
    rejected(run(
        &gzip(b"<osmChange></osmChange>"),
        1024,
        1024,
        Some(&path),
    ));
    assert_eq!(fs::read(&path).unwrap(), data);
    fs::remove_file(path).unwrap();
}
