"""Build ../airports-main.json and ../airports-small.json from the public-domain OurAirports CSV files.

python build-airports.py <folder with airports.csv and runways.csv>

Runways without surveyed ends are placed on the airport reference point using the
published length and heading. They are flagged as approximate.

The main file holds medium and large airports and every place in starts.js, so the menu
is usable early. The small one, four times the size, follows. Both store columns rather
than rows, with differences between neighbours, which halves them. airport-data.js reads them.
"""
import csv
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

FT = 0.3048
M = 111194.9
TYPES = {"small_airport": 0, "medium_airport": 1, "large_airport": 2}
UNPAVED = re.compile(r"GRS|GRA|TURF|DIRT|GVL|GRV|SAND|CLAY|LAT|SOD|EARTH|SOIL|SNOW|ICE|UNP|MURAM|COR|SILT", re.I)
WATER = re.compile(r"^\s*WAT", re.I)


def num(text):
    try:
        return float(text)
    except ValueError:
        return None


def heading_of(row):
    for key, ident, turn in (("le_heading_degT", "le_ident", 0), ("he_heading_degT", "he_ident", 180)):
        value = num(row[key])
        if value is not None:
            return (value + turn) % 360
        match = re.match(r"(\d{1,2})(?!\d)", row[ident])
        if match and 1 <= int(match[1]) <= 36:
            return (int(match[1]) * 10 + turn) % 360
    return None


def shift(lat, lon, heading, metres):
    h = math.radians(heading)
    return (lat + metres * math.cos(h) / M,
            lon + metres * math.sin(h) / (M * max(0.02, math.cos(math.radians(lat)))))


def distance(a, b):
    dlon = (b[1] - a[1] + 180) % 360 - 180
    return math.hypot((b[0] - a[0]) * M, dlon * M * math.cos(math.radians(a[0])))


def pack(names, runways):
    """Columns for airports, and for runways: count per airport, micro-degrees, metres."""
    micro = lambda v: round(v * 1e6)
    count = defaultdict(int)
    for r in runways:
        count[r[0]] += 1
    airports = [list(names), *([a[i] for a in names.values()] for i in range(5)), [count[c] for c in names]]
    columns = [[r[1] for r in runways], [r[2] for r in runways],
               [micro(r[3]) for r in runways], [micro(r[4]) for r in runways],
               [micro(r[5]) - micro(r[3]) for r in runways], [micro(r[6]) - micro(r[4]) for r in runways],
               [r[7] for r in runways], [r[8] for r in runways], [r[9] for r in runways],
               [r[10] - r[9] for r in runways], [r[11] for r in runways], [r[12] for r in runways]]
    displaced = [[i, *r[13:]] for i, r in enumerate(runways) if len(r) > 13]
    return {"airports": airports, "runways": columns, "displaced": displaced}


def main(folder):
    read = lambda name: csv.DictReader((folder / name).open(encoding="utf-8"))
    airports = {a["ident"]: a for a in read("airports.csv") if a["type"] in TYPES and a["ident"] != "EGLL"}
    surveyed, placed = defaultdict(list), defaultdict(list)
    for r in read("runways.csv"):
        a = airports.get(r["airport_ident"])
        if not a or r["closed"] == "1" or WATER.match(r["surface"]) or re.match(r"H\d", r["le_ident"]):
            continue
        centre = float(a["latitude_deg"]), float(a["longitude_deg"])
        le = num(r["le_latitude_deg"]), num(r["le_longitude_deg"])
        he = num(r["he_latitude_deg"]), num(r["he_longitude_deg"])
        length = (num(r["length_ft"]) or 0) * FT
        ends = [p for p in (le, he) if None not in p and distance(centre, p) < 15000]
        approximate = 0
        if len(ends) < 2 or not 180 <= distance(le, he) <= 6500:
            heading = heading_of(r)
            if heading is None or not 180 <= length <= 6500:
                continue
            approximate = 1
            if len(ends) == 1 and ends[0] == le:
                he = shift(*le, heading, length)
            elif len(ends) == 1:
                le = shift(*he, heading + 180, length)
            else:
                le, he = shift(*centre, heading, -length / 2), shift(*centre, heading, length / 2)
        field = num(a["elevation_ft"])
        low, high = num(r["le_elevation_ft"]), num(r["he_elevation_ft"])
        # Zero is a common placeholder for a missing threshold elevation.
        fix = lambda v: field if v is None or (v == 0 and field) or (field is not None and abs(v - field) > 900) else v
        low, high = fix(low), fix(high)
        low = high if low is None else low
        high = low if high is None else high
        paved = 0 if UNPAVED.search(r["surface"]) else 1
        width = round((num(r["width_ft"]) or (100 if paved else 60)) * FT)
        row = [r["airport_ident"], r["le_ident"].strip() or "01", r["he_ident"].strip() or "19",
               round(le[0], 6), round(le[1], 6), round(he[0], 6), round(he[1], 6),
               min(85, max(9, width)), int(r["lighted"] == "1"),
               round((low or 0) * FT), round((high or 0) * FT), paved, approximate]
        # Displaced thresholds in metres. Implausible ones are dropped.
        moved = [round((num(r[k]) or 0) * FT) for k in ("le_displaced_threshold_ft", "he_displaced_threshold_ft")]
        moved = [m if 15 <= m <= 0.4 * distance(le, he) else 0 for m in moved]
        if any(moved):
            row += moved
        (placed if approximate else surveyed)[r["airport_ident"]].append((distance(le, he), row))
    runways, names = [], {}
    for code in sorted(airports):
        rows = [row for _, row in surveyed[code]]
        if not rows and placed[code]:
            # Several unsurveyed runways would all overlap, so keep the longest.
            rows = [max(placed[code])[1]]
        if rows:
            a = airports[code]
            runways += rows
            names[code] = [a["name"], a["municipality"], a["iso_country"], a["iata_code"], TYPES[a["type"]]]
    out = Path(__file__).resolve().parent.parent
    listed = set(re.findall(r"'([A-Z0-9]{4})'", (out / "starts.js").read_text(encoding="utf-8")))
    main_codes = {c for c, a in names.items() if a[4] > 0 or c in listed}
    for name, codes in (("airports-main.json", main_codes), ("airports-small.json", set(names) - main_codes)):
        data = pack({c: names[c] for c in sorted(codes)}, [r for r in runways if r[0] in codes])
        (out / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
    print(len(names), "airports", len(runways), "runways", sum(r[12] for r in runways), "approximate")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
