#!/usr/bin/env python3
"""Build a smooth Pangea land contour from the CC0 reference raster.

No third-party dependencies (Python 3.10+ standard library only).

Pipeline:
  1. Decode maps/raw/pangea_modern_cc0.png (RGBA, 8-bit, non-interlaced).
  2. Turn the distance from the navy ocean colour into a 0..1 landness field.
  3. Extract iso-contours with marching squares (sub-pixel intersections).
  4. Classify loops by nesting depth (even = landmass, odd = lake/hole).
  5. Simplify closed loops (Ramer-Douglas-Peucker) and smooth them (Chaikin).
  6. Write maps/derived/pangea_land.geojson and maps/derived/pangea_land.svg.

Coordinate space: top-left origin, x to the right, y down, 1000 x 1032.5 units
(the source raster keeps its 1200:1239 aspect ratio). This is raster-like game
space, NOT geographic longitude/latitude.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import zlib
from collections import defaultdict
from pathlib import Path

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
OCEAN_RGB = (11, 10, 50)


def read_png_rgba(path: Path) -> tuple[int, int, list[bytearray]]:
    """Decode an 8-bit RGB/RGBA non-interlaced PNG into RGBA scanlines."""
    data = path.read_bytes()
    if data[:8] != PNG_SIGNATURE:
        raise ValueError("not a PNG file")
    pos = 8
    idat = bytearray()
    width = height = 0
    color_type = bit_depth = interlace = -1
    while pos < len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        kind = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if kind == b"IHDR":
            width, height, bit_depth, color_type, comp, filt, interlace = struct.unpack(
                ">IIBBBBB", chunk
            )
            if comp != 0 or filt != 0:
                raise ValueError("unsupported PNG compression/filter method")
        elif kind == b"IDAT":
            idat += chunk
        elif kind == b"IEND":
            break
    if bit_depth != 8 or interlace != 0 or color_type not in (2, 6):
        raise ValueError(
            f"unsupported PNG format: bit_depth={bit_depth}, color_type={color_type}, "
            f"interlace={interlace}"
        )

    channels = 4 if color_type == 6 else 3
    raw = zlib.decompress(bytes(idat))
    stride = width * channels
    rows: list[bytearray] = []
    prev = bytearray(stride)
    off = 0
    for _ in range(height):
        ftype = raw[off]
        off += 1
        cur = bytearray(raw[off : off + stride])
        off += stride
        if ftype == 1:  # Sub
            for i in range(channels, stride):
                cur[i] = (cur[i] + cur[i - channels]) & 255
        elif ftype == 2:  # Up
            for i in range(stride):
                cur[i] = (cur[i] + prev[i]) & 255
        elif ftype == 3:  # Average
            for i in range(stride):
                a = cur[i - channels] if i >= channels else 0
                cur[i] = (cur[i] + ((a + prev[i]) >> 1)) & 255
        elif ftype == 4:  # Paeth
            for i in range(stride):
                a = cur[i - channels] if i >= channels else 0
                b = prev[i]
                c = prev[i - channels] if i >= channels else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pred = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                cur[i] = (cur[i] + pred) & 255
        elif ftype != 0:
            raise ValueError(f"unknown PNG filter {ftype}")
        rows.append(cur)
        prev = cur

    if channels == 3:
        rgba_rows = []
        for row in rows:
            rgba = bytearray(width * 4)
            for x in range(width):
                rgba[4 * x : 4 * x + 3] = row[3 * x : 3 * x + 3]
                rgba[4 * x + 3] = 255
            rgba_rows.append(rgba)
        rows = rgba_rows
    return width, height, rows


def make_landness(width: int, height: int, rows: list[bytearray], lo: float, hi: float):
    """0 = ocean, 1 = land; iso level 0.5 equals colour distance (lo+hi)/2."""
    span = hi - lo
    field: list[list[float]] = []
    for y in range(height):
        row = rows[y]
        out = [0.0] * width
        for x in range(width):
            dr = row[4 * x] - OCEAN_RGB[0]
            dg = row[4 * x + 1] - OCEAN_RGB[1]
            db = row[4 * x + 2] - OCEAN_RGB[2]
            d = math.sqrt(dr * dr + dg * dg + db * db)
            v = (d - lo) / span
            out[x] = 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)
        field.append(out)
    return field


def marching_squares_loops(field: list[list[float]], iso: float = 0.5):
    """Return closed polylines (without duplicated last point) of the iso-contour."""
    h, w = len(field), len(field[0])
    segments: list[tuple[tuple[float, float], tuple[float, float]]] = []

    for y in range(h - 1):
        fy, fy1 = field[y], field[y + 1]
        for x in range(w - 1):
            a, b, c, d = fy[x], fy[x + 1], fy1[x + 1], fy1[x]
            hi_a, hi_b, hi_c, hi_d = a >= iso, b >= iso, c >= iso, d >= iso
            case = (1 if hi_a else 0) | (2 if hi_b else 0) | (4 if hi_c else 0) | (8 if hi_d else 0)
            if case == 0 or case == 15:
                continue

            T = R = B = L = None
            if hi_a != hi_b:
                T = (x + 0.5 + (iso - a) / (b - a), y + 0.5)
            if hi_b != hi_c:
                R = (x + 1.5, y + 0.5 + (iso - b) / (c - b))
            if hi_d != hi_c:
                B = (x + 0.5 + (iso - d) / (c - d), y + 1.5)
            if hi_a != hi_d:
                L = (x + 0.5, y + 0.5 + (iso - a) / (d - a))

            def e(name):
                if name == "T":
                    return T
                if name == "R":
                    return R
                if name == "B":
                    return B
                return L

            if case == 1:
                pairs = (("L", "T"),)
            elif case == 2:
                pairs = (("T", "R"),)
            elif case == 3:
                pairs = (("L", "R"),)
            elif case == 4:
                pairs = (("R", "B"),)
            elif case == 5:
                center_hi = (a + b + c + d) * 0.25 >= iso
                pairs = (("T", "R"), ("L", "B")) if center_hi else (("L", "T"), ("R", "B"))
            elif case == 6:
                pairs = (("T", "B"),)
            elif case == 7:
                pairs = (("L", "B"),)
            elif case == 8:
                pairs = (("B", "L"),)
            elif case == 9:
                pairs = (("T", "B"),)
            elif case == 10:
                center_hi = (a + b + c + d) * 0.25 >= iso
                pairs = (("L", "T"), ("R", "B")) if center_hi else (("T", "R"), ("L", "B"))
            elif case == 11:
                pairs = (("R", "B"),)
            elif case == 12:
                pairs = (("L", "R"),)
            elif case == 13:
                pairs = (("T", "R"),)
            else:  # 14
                pairs = (("T", "L"),)
            for e1, e2 in pairs:
                p, q = e(e1), e(e2)
                if p is None or q is None:
                    raise AssertionError(f"missing edge for case {case} at {x},{y}")
                segments.append((p, q))

    def key(p):
        return (round(p[0], 5), round(p[1], 5))

    adjacency: dict[tuple[float, float], list[tuple[int, tuple[float, float]]]] = defaultdict(list)
    for idx, (p, q) in enumerate(segments):
        adjacency[key(p)].append((idx, q))
        adjacency[key(q)].append((idx, p))

    used = [False] * len(segments)
    loops: list[list[tuple[float, float]]] = []
    for start_idx in range(len(segments)):
        if used[start_idx]:
            continue
        p0, p1 = segments[start_idx]
        used[start_idx] = True
        start_key = key(p0)
        points = [p0]
        cur = p1
        while True:
            points.append(cur)
            if key(cur) == start_key:
                points.pop()
                break
            nxt = None
            for j, other in adjacency[key(cur)]:
                if not used[j]:
                    nxt = (j, other)
                    break
            if nxt is None:
                break
            j, other = nxt
            used[j] = True
            cur = other
        if len(points) >= 3:
            loops.append(points)
    return loops


def signed_area(points):
    s = 0.0
    n = len(points)
    for i in range(n):
        x1, y1 = points[i]
        x2, y2 = points[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return s * 0.5


def point_in_polygon(pt, poly):
    x, y = pt
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y):
            x_cross = (xj - xi) * (y - yi) / (yj - yi) + xi
            if x < x_cross:
                inside = not inside
        j = i
    return inside


def rdp_open(points, eps):
    n = len(points)
    if n < 3:
        return points[:]
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        ax, ay = points[i]
        bx, by = points[j]
        dx, dy = bx - ax, by - ay
        den = dx * dx + dy * dy
        max_d = -1.0
        max_k = -1
        for k in range(i + 1, j):
            px, py = points[k]
            if den == 0.0:
                dd = math.hypot(px - ax, py - ay)
            else:
                dd = abs(dy * px - dx * py + bx * ay - by * ax) / math.sqrt(den)
            if dd > max_d:
                max_d, max_k = dd, k
        if max_d > eps:
            keep[max_k] = True
            stack.append((i, max_k))
            stack.append((max_k, j))
    return [points[i] for i in range(n) if keep[i]]


def simplify_closed(points, eps):
    n = len(points)
    if n < 6 or eps <= 0:
        return points[:]
    # Split the ring at two far-apart points so that RDP anchors do not cut a corner.
    ia = 0
    ib = max(range(n), key=lambda i: (points[i][0] - points[ia][0]) ** 2 + (points[i][1] - points[ia][1]) ** 2)
    ia = max(range(n), key=lambda i: (points[i][0] - points[ib][0]) ** 2 + (points[i][1] - points[ib][1]) ** 2)
    if ia == ib:
        return points[:]
    chain1 = [points[(ia + k) % n] for k in range((ib - ia) % n + 1)]
    chain2 = [points[(ib + k) % n] for k in range((ia - ib) % n + 1)]
    s1 = rdp_open(chain1, eps)
    s2 = rdp_open(chain2, eps)
    return s1[:-1] + s2[:-1]


def chaikin_closed(points, iterations):
    for _ in range(iterations):
        new = []
        n = len(points)
        for i in range(n):
            ax, ay = points[i]
            bx, by = points[(i + 1) % n]
            new.append((0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by))
            new.append((0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by))
        points = new
    return points


def build(args):
    src = Path(args.source)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    w, h, rows = read_png_rgba(src)
    field = make_landness(w, h, rows, args.dist_lo, args.dist_hi)
    loops = marching_squares_loops(field)

    records = []
    for pts in loops:
        area = abs(signed_area(pts))
        if area < 0.5:
            continue
        records.append({"pts": pts, "area": area, "depth": 0, "parent": None, "holes": []})
    records.sort(key=lambda r: r["area"], reverse=True)
    for i, rec in enumerate(records):
        probe = rec["pts"][0]
        containing = [j for j in range(i) if point_in_polygon(probe, records[j]["pts"])]
        rec["depth"] = len(containing)
        rec["parent"] = containing[-1] if containing else None

    # depth even -> landmass; odd -> hole/lake
    landmasses = []
    for i, rec in enumerate(records):
        if rec["depth"] % 2 == 0:
            if rec["area"] < args.min_island_area:
                continue
            landmasses.append(rec)
        else:
            parent = records[rec["parent"]]
            if rec["area"] >= args.min_hole_area and parent["depth"] % 2 == 0:
                parent["holes"].append(rec)
    # Drop holes that belong to landmasses removed by the area filter.
    kept_ids = {id(r) for r in landmasses}
    for rec in landmasses:
        rec["holes"] = [hh for hh in rec["holes"] if id(records[hh["parent"]]) in kept_ids]

    scale = args.world_width / float(w)
    world_h = h * scale

    def transform(pts):
        simplified = simplify_closed(pts, args.simplify)
        smooth = chaikin_closed(simplified, args.smooth_iterations)
        return [(round(x * scale, 2), round(y * scale, 2)) for x, y in smooth]

    features = []
    svg_paths = []
    total_vertices = 0
    land_area_units = 0.0
    for idx, rec in enumerate(sorted(landmasses, key=lambda r: r["area"], reverse=True), start=1):
        outer_src = rec["pts"]
        outer = transform(outer_src)
        hole_rings = []
        holes_area = 0.0
        for hole in sorted(rec["holes"], key=lambda r: r["area"], reverse=True):
            hole_rings.append(transform(hole["pts"]))
            holes_area += hole["area"]
        land_area_units += (rec["area"] - holes_area) * scale * scale
        total_vertices += len(outer) + sum(len(r) for r in hole_rings)

        outer_closed = outer + [outer[0]]
        coords = [outer_closed] + [r + [r[0]] for r in hole_rings]
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "kind": "landmass",
                    "id": idx,
                    "holes": len(hole_rings),
                    "areaPx": round(rec["area"], 2),
                },
                "geometry": {"type": "Polygon", "coordinates": coords},
            }
        )
        rings = [outer_closed] + [r + [r[0]] for r in hole_rings]
        d = " ".join(
            "M " + " L ".join(f"{x:.2f} {y:.2f}" for x, y in ring) + " Z" for ring in rings
        )
        svg_paths.append(f'    <path id="landmass-{idx}" d="{d}"/>')

    geojson = {
        "type": "FeatureCollection",
        "name": "pangea_land",
        "pangea": {
            "coordinateSpace": "top-left origin, x right, y down (raster-like; not lon/lat)",
            "width": args.world_width,
            "height": round(world_h, 3),
            "sourceRaster": {
                "file": "maps/raw/pangea_modern_cc0.png",
                "width": w,
                "height": h,
                "sha256": hashlib.sha256(src.read_bytes()).hexdigest(),
            },
            "license": "CC0-1.0 (derived from CC0 reference raster)",
            "method": (
                "marching squares iso=0.5 on colour-distance landness; nesting parity for holes; "
                f"RDP simplify epsilon={args.simplify}px; Chaikin smoothing x{args.smooth_iterations}"
            ),
            "parameters": {
                "distLo": args.dist_lo,
                "distHi": args.dist_hi,
                "simplifyPx": args.simplify,
                "smoothIterations": args.smooth_iterations,
                "minIslandAreaPx": args.min_island_area,
                "minHoleAreaPx": args.min_hole_area,
            },
        },
        "features": features,
    }
    geojson_path = out_dir / "pangea_land.geojson"
    geojson_path.write_text(json.dumps(geojson, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    svg_path = out_dir / "pangea_land.svg"
    svg = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {args.world_width} {world_h:.3f}" '
        f'width="{args.world_width}" height="{world_h:.3f}" role="img" aria-labelledby="title desc">\n'
        '  <title id="title">Pangea land contour</title>\n'
        '  <desc id="desc">Smooth land outline derived from the CC0 raster "Pangea modern.png". '
        'Coordinate space: top-left origin, y down; not geographic lon/lat.</desc>\n'
        f'  <g fill="#aebf8a" fill-rule="evenodd" stroke="none">\n' + "\n".join(svg_paths) + "\n  </g>\n</svg>\n"
    )
    svg_path.write_text(svg, encoding="utf-8")

    bbox = {
        "minX": min(x for f in features for ring in f["geometry"]["coordinates"] for x, _ in ring),
        "minY": min(y for f in features for ring in f["geometry"]["coordinates"] for _, y in ring),
        "maxX": max(x for f in features for ring in f["geometry"]["coordinates"] for x, _ in ring),
        "maxY": max(y for f in features for ring in f["geometry"]["coordinates"] for _, y in ring),
    }
    summary = {
        "source": str(src),
        "rawLoops": len(loops),
        "landmasses": len(features),
        "landmassAreaPx": round(sum(r["area"] for r in landmasses), 1),
        "withHoles": sum(1 for r in landmasses if r["holes"]),
        "holes": sum(len(r["holes"]) for r in landmasses),
        "vertices": total_vertices,
        "worldSize": [args.world_width, round(world_h, 3)],
        "landFillFraction": round(land_area_units / (args.world_width * world_h), 4),
        "bbox": bbox,
        "files": {
            "geojson": [str(geojson_path), geojson_path.stat().st_size],
            "svg": [str(svg_path), svg_path.stat().st_size],
        },
    }
    return summary


def main():
    here = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", default=str(here / "maps" / "raw" / "pangea_modern_cc0.png"))
    ap.add_argument("--out-dir", default=str(here / "maps" / "derived"))
    ap.add_argument("--world-width", type=float, default=1000.0)
    ap.add_argument("--dist-lo", type=float, default=10.0)
    ap.add_argument("--dist-hi", type=float, default=42.0)
    ap.add_argument("--simplify", type=float, default=0.7, help="RDP epsilon in source pixels")
    ap.add_argument("--smooth-iterations", type=int, default=2)
    ap.add_argument("--min-island-area", type=float, default=10.0, help="source px^2")
    ap.add_argument("--min-hole-area", type=float, default=20.0, help="source px^2")
    args = ap.parse_args()
    summary = build(args)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
