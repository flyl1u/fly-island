"""Generate the offline weather table from AreaCity's pinned MIT release.

Pass the directory containing ok_data_level3.csv and ok_geo.csv.
Only the division names and representative points are carried over.
"""

import csv
import math
import sys
from pathlib import Path


MAINLAND = set("11 12 13 14 15 21 22 23 31 32 33 34 35 36 37 41 42 43 44 45 46 50 51 52 53 54 61 62 63 64 65".split())
MUNICIPALITIES = {"1101": "11", "1201": "12", "3101": "31", "5001": "50", "5002": "50"}


def gcj_offset(lat, lon):
    """GCJ-02 offset from WGS-84 in degrees, using the conventional inverse model."""
    x, y = lon - 105, lat - 35
    waves = (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
    dlat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    dlat += waves + (20 * math.sin(y * math.pi) + 40 * math.sin(y * math.pi / 3)) * 2 / 3
    dlat += (160 * math.sin(y * math.pi / 12) + 320 * math.sin(y * math.pi / 30)) * 2 / 3
    dlon = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    dlon += waves + (20 * math.sin(x * math.pi) + 40 * math.sin(x * math.pi / 3)) * 2 / 3
    dlon += (150 * math.sin(x * math.pi / 12) + 300 * math.sin(x * math.pi / 30)) * 2 / 3
    rad = math.radians(lat)
    eccentricity_squared = 0.006693421622965943
    axis = 6378245.0
    factor = 1 - eccentricity_squared * math.sin(rad) ** 2
    return (
        math.degrees(dlat * factor ** 1.5 / (axis * (1 - eccentricity_squared))),
        math.degrees(dlon * math.sqrt(factor) / (axis * math.cos(rad))),
    )


def to_wgs84(gcj_lat, gcj_lon):
    lat, lon = gcj_lat, gcj_lon
    for _ in range(4):
        dlat, dlon = gcj_offset(lat, lon)
        lat, lon = gcj_lat - dlat, gcj_lon - dlon
    return lat, lon


def generate(source, target):
    # Some boundary cells are several megabytes. Read the points only.
    csv.field_size_limit(32 * 1024 * 1024)
    with (source / "ok_geo.csv").open(encoding="utf-8-sig", newline="") as file:
        points = {row["id"]: row["geo"] for row in csv.DictReader(file)}
    rows = {}
    with (source / "ok_data_level3.csv").open(encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            if row["id"][:2] not in MAINLAND or row["id"] in MUNICIPALITIES:
                continue
            # The upstream duplicates cities with no county layer as synthetic children.
            rows.setdefault(row["ext_id"][:6], row)
    ids = {row["id"]: code for code, row in rows.items()}
    output = []
    missing = []
    for code, row in sorted(rows.items()):
        point = points.get(row["id"])
        if not point or point == "EMPTY":
            missing.append((code, row["ext_name"]))
            continue
        lon, lat = map(float, point.split())
        if not (3 < lat < 55 and 73 < lon < 136):
            raise ValueError(f"Unexpected mainland point {code}: {point}")
        lat, lon = to_wgs84(lat, lon)
        parent = MUNICIPALITIES.get(row["pid"], row["pid"])
        syllables = row["pinyin"].split()
        output.append((code, ids.get(parent, ""), row["ext_name"], row["name"],
                       "".join(syllables), "".join(syllable[0] for syllable in syllables),
                       f"{lat:.5f}", f"{lon:.5f}"))
    target.write_text("".join("\t".join(line) + "\n" for line in output), encoding="utf-8", newline="\n")
    print(f"{len(output)} divisions, {target.stat().st_size} bytes")
    print(f"Missing upstream points: {missing}")


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    generate(Path(sys.argv[1]), root / "src-tauri/src/weather/china_cities.tsv")
