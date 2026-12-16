#!/usr/bin/env python3
"""Offline verification for T1 map sources and the derived Pangea contour.

Run from the project root:
    python tools/verify_t1.py

Exit code 0 means every check passed.
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAPS = ROOT / "maps"
RAW = MAPS / "raw"
DERIVED = MAPS / "derived"
SVG_NS = "{http://www.w3.org/2000/svg}"

EXPECTED_RAW_SHA256 = {
    "ne_50m_land.geojson": "e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b",
    "world-atlas-land-50m.json": "619477ff690c086885e45cb91707d783805561bd75ae8e437b7d4694b0204e0f",
    "BlankMap-World.svg": "319517c2c5eb575a060487f2af3f04d274ebb348b6a874345a22c7103018cccf",
    "pangea_modern_cc0.png": "97cac2d54b556bc3344551a880f08517a734eb4316dbb44b829427b8c0bc1dc6",
}

checks = 0


def check(condition, message):
    global checks
    checks += 1
    if not condition:
        raise AssertionError(message)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def bbox_from_coords(coords, box):
    if coords and isinstance(coords[0], (int, float)):
        x, y = coords
        box[0] = min(box[0], x)
        box[1] = min(box[1], y)
        box[2] = max(box[2], x)
        box[3] = max(box[3], y)
    else:
        for item in coords:
            bbox_from_coords(item, box)


def point_in_polygon(pt, poly):
    x, y = pt
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y):
            if x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                inside = not inside
        j = i
    return inside


def ring_area(ring):
    return 0.5 * sum(
        ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1]
        for i in range(len(ring))
    )


def main():
    # 1. Raw files exist and match the recorded checksums.
    for name, expected in EXPECTED_RAW_SHA256.items():
        p = RAW / name
        check(p.is_file(), f"missing raw source: {p}")
        check(sha256(p) == expected, f"sha256 mismatch: {name}")
    check((RAW / "LICENSE-world-atlas.txt").is_file(), "missing world-atlas ISC license text")
    check((MAPS / "SOURCES.md").is_file(), "missing maps/SOURCES.md")
    print(f"PASS raw files + checksums ({len(EXPECTED_RAW_SHA256)} sources)")

    # 2. Natural Earth 1:50m land GeoJSON.
    ne = json.loads((RAW / "ne_50m_land.geojson").read_text(encoding="utf-8"))
    check(ne.get("type") == "FeatureCollection", "Natural Earth is not a FeatureCollection")
    check(ne.get("name") == "ne_50m_land", "unexpected Natural Earth dataset name")
    check(len(ne["features"]) == 1420, "unexpected Natural Earth feature count")
    ne_box = [1e9, 1e9, -1e9, -1e9]
    ne_types = set()
    for feature in ne["features"]:
        geom = feature["geometry"]
        ne_types.add(geom["type"])
        bbox_from_coords(geom["coordinates"], ne_box)
    check(ne_types == {"Polygon", "MultiPolygon"}, f"unexpected NE geometry types: {ne_types}")
    check(abs(ne_box[0] + 180) < 1e-6 and abs(ne_box[1] + 89.9989) < 1e-3, "unexpected NE min bbox")
    check(abs(ne_box[2] - 180) < 1e-6 and abs(ne_box[3] - 83.5996) < 1e-3, "unexpected NE max bbox")
    print(f"PASS Natural Earth 1:50m land ({len(ne['features'])} features, bbox {ne_box})")

    # 3. world-atlas 50m TopoJSON.
    wa = json.loads((RAW / "world-atlas-land-50m.json").read_text(encoding="utf-8"))
    check(wa.get("type") == "Topology", "world-atlas is not a Topology")
    check(list(wa.get("objects", {}).keys()) == ["land"], "unexpected world-atlas objects")
    check(wa["objects"]["land"]["type"] == "GeometryCollection", "unexpected land object")
    check(len(wa["arcs"]) == 1425, "unexpected world-atlas arc count")
    check(len(wa["arcs"][0]) > 10, "first world-atlas arc is too short")
    check(wa["transform"]["scale"] == [0.0036000360003600037, 0.001736003453784538], "unexpected transform")
    check(wa["bbox"] == [-180, -89.999, 180, 83.599609375], "unexpected world-atlas bbox")
    print(f"PASS world-atlas land-50m ({len(wa['arcs'])} arcs, quantized TopoJSON)")

    # 4. Wikimedia BlankMap-World.svg (fallback source).
    svg_text = (RAW / "BlankMap-World.svg").read_text(encoding="utf-8")
    svg_root = ET.fromstring(svg_text)
    check(svg_root.tag == SVG_NS + "svg", "BlankMap-World root is not svg")
    check(svg_root.attrib.get("width") == "2754" and svg_root.attrib.get("height") == "1398", "unexpected SVG size")
    paths = list(svg_root.iter(SVG_NS + "path"))
    check(len(paths) == 2212, f"unexpected BlankMap-World path count: {len(paths)}")
    check(svg_root.find(SVG_NS + "title") is not None, "BlankMap-World has no title")
    print(f"PASS BlankMap-World.svg ({len(paths)} paths, {len(svg_text)} chars)")

    # 5. Derived Pangea contour.
    pg = json.loads((DERIVED / "pangea_land.geojson").read_text(encoding="utf-8"))
    check(pg.get("type") == "FeatureCollection", "Pangea is not a FeatureCollection")
    meta = pg.get("pangea", {})
    width, height = meta.get("width"), meta.get("height")
    check((width, height) == (1000.0, 1032.5), "unexpected Pangea world size")
    check("not lon/lat" in meta.get("coordinateSpace", ""), "Pangea coordinate space is not documented")
    check(meta.get("sourceRaster", {}).get("sha256") == EXPECTED_RAW_SHA256["pangea_modern_cc0.png"], "Pangea source hash mismatch")
    check("CC0" in meta.get("license", ""), "Pangea license is not recorded as CC0")
    features = pg.get("features", [])
    check(len(features) >= 1, "Pangea has no landmasses")
    ring_count = holes = vertices = 0
    box = [1e9, 1e9, -1e9, -1e9]
    for feature in features:
        geom = feature["geometry"]
        check(geom["type"] == "Polygon", "Pangea feature is not a Polygon")
        rings = geom["coordinates"]
        check(len(rings) >= 1, "empty Polygon")
        outer = rings[0]
        check(outer[0] == outer[-1], "outer ring is not closed")
        check(abs(ring_area(outer[:-1])) > 1.0, "degenerate outer ring")
        for ring in rings:
            ring_count += 1
            vertices += len(ring)
            check(ring[0] == ring[-1], "ring is not closed")
            check(len(ring) >= 4, "ring has fewer than 4 points")
            signed = ring_area(ring[:-1])
            check(abs(signed) > 1e-4, "zero-area ring")
            for x, y in ring:
                check(math.isfinite(x) and math.isfinite(y), "non-finite coordinate")
                check(0 <= x <= width and 0 <= y <= height, f"coordinate outside world: {(x, y)}")
                box[0], box[1] = min(box[0], x), min(box[1], y)
                box[2], box[3] = max(box[2], x), max(box[3], y)
        for hole in rings[1:]:
            holes += 1
            check(point_in_polygon(hole[0], outer), "hole is not inside its landmass outer ring")
    check(box[0] > 0 and box[1] > 0 and box[2] < width and box[3] < height, f"Pangea bbox touches border: {box}")
    check(len(features) == 10 and holes == 65, f"unexpected Pangea topology: {len(features)} landmasses, {holes} holes")
    unique_vertices = vertices - ring_count  # every closed ring repeats its first point once
    check(unique_vertices == 12452, f"unexpected Pangea vertex count: {unique_vertices}")
    print(f"PASS Pangea GeoJSON ({len(features)} landmasses, {holes} holes, {ring_count} rings, {unique_vertices} vertices, bbox {box})")

    # 6. Pangea SVG mirrors the GeoJSON.
    psvg = ET.parse(DERIVED / "pangea_land.svg").getroot()
    check(psvg.tag == SVG_NS + "svg", "Pangea SVG root is not svg")
    check(psvg.attrib.get("viewBox") == "0 0 1000.0 1032.500", f"unexpected Pangea viewBox: {psvg.attrib.get('viewBox')}")
    p_paths = list(psvg.iter(SVG_NS + "path"))
    check(len(p_paths) == len(features), "Pangea SVG path count does not match GeoJSON features")
    svg_raw = (DERIVED / "pangea_land.svg").read_text(encoding="utf-8")
    check("NaN" not in svg_raw and "inf" not in svg_raw.lower(), "Pangea SVG contains non-finite numbers")
    print(f"PASS Pangea SVG ({len(p_paths)} paths, viewBox {psvg.attrib.get('viewBox')})")

    # 7. Elevation source is documented in SOURCES.md.
    sources = (MAPS / "SOURCES.md").read_text(encoding="utf-8")
    for token in [
        "ETOPO_2022_v1_60s_N90W180_surface.tif",
        "10.25921/fd45-gt74",
        "CC0-1.0",
        "world-atlas",
        "BlankMap-World.svg",
        "pangea_modern_cc0.png",
        "Natural Earth",
    ]:
        check(token in sources, f"SOURCES.md is missing: {token}")
    print("PASS maps/SOURCES.md references all key sources and licenses")

    print(f"\nALL T1 CHECKS PASSED ({checks} assertions)")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except AssertionError as exc:
        print(f"FAIL: {exc}")
        sys.exit(1)
