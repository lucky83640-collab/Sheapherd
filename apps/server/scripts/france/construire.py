#!/usr/bin/env python3
"""
Construit les données de vigilance de toute la France dans apps/server/data/france/<département>.json.gz.

Usage : python3 construire.py <dossier des fichiers téléchargés>
Dépendances : pip install duckdb h3 pyproj
Fichiers attendus dans le dossier (tous sur data.gouv.fr, Licence Ouverte 2.0) :
  ssmsi.csv.gz       SSMSI, base communale de la délinquance enregistrée (csv compressé)
  contours.gpkg      Admin Express COG simplifiée (IGN), couche « commune »
  extinction.gpkg    Cerema, cartographie nationale des pratiques d'éclairage nocturne
  stops.csv          Arrêts de transport en France (transport.data.gouv.fr)
  etab.parquet       Insee, Sirene, StockEtablissement (parquet)

Aucune donnée sociale (revenus, QPV, origine) n'est lue. Les établissements ne servent qu'à compter
des commerces, des bars et des adresses d'activité par cellule : aucun nom n'est gardé.
Lancer ensuite : npx tsx apps/server/scripts/france/apercu.ts
"""
import csv
import gzip
import io
import json
import math
import sqlite3
import struct
import sys
from collections import Counter, defaultdict
from multiprocessing import Pool
from pathlib import Path

import duckdb
import h3
from pyproj import Transformer

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / "data" / "france"
RES = 9
YEARS = ("2023", "2024", "2025")
INDICATORS = ["Violences physiques hors cadre familial", "Violences sexuelles", "Vols violents sans arme"]
CITIES_WITH_DISTRICTS = {"75056", "69123", "13055"}
# Lissage : une commune où l'on attend peu de faits est rapprochée de la moyenne nationale.
SMOOTHING = 5
# Il faut au moins 2 indicateurs publiés sur 3, sinon la commune est « sans données ».
MIN_INDICATORS = 2


def dept_of(code):
    return code[:3] if code.startswith("97") else code[:2]


def district_name(code):
    base = {"751": 75100, "693": 69380, "132": 13200}[code[:3]]
    n = int(code) - base
    city = {"751": "Paris", "693": "Lyon", "132": "Marseille"}[code[:3]]
    return f"{city} {'1er' if n == 1 else f'{n}e'} arrondissement"


def is_district(code):
    return code[:3] in ("751", "132") or "69381" <= code <= "69389"


def read_index():
    """Indice par commune : 1 = moyenne nationale par habitant ; None = pas assez de chiffres publiés."""
    facts = defaultdict(lambda: [None] * len(INDICATORS))
    person_years = defaultdict(float)
    seen = set()
    undisclosed = [0.0] * len(INDICATORS)
    with io.TextIOWrapper(gzip.open(SRC / "ssmsi.csv.gz"), "utf8") as f:
        for r in csv.DictReader(f, delimiter=";"):
            if r["annee"] not in YEARS or r["indicateur"] not in INDICATORS:
                continue
            code = next(v for k, v in r.items() if k.startswith("CODGEO"))
            if code in CITIES_WITH_DISTRICTS:
                continue
            k = INDICATORS.index(r["indicateur"])
            if (code, r["annee"]) not in seen:
                seen.add((code, r["annee"]))
                person_years[code] += float(r["insee_pop"]) if r["insee_pop"] != "NA" else 0
            if r["est_diffuse"] == "diff":
                facts[code][k] = (facts[code][k] or 0) + float(r["nombre"].replace(",", "."))
            elif r["complement_info_nombre"] != "NA":
                undisclosed[k] += float(r["complement_info_nombre"].replace(",", "."))
    total = sum(person_years.values())
    national = [
        (sum(v[k] for v in facts.values() if v[k] is not None) + undisclosed[k]) / total for k in range(len(INDICATORS))
    ]
    print("Taux nationaux pour 1 000 hab. et par an :", [round(1000 * n, 2) for n in national])
    out = {}
    for code, py in person_years.items():
        logs = [
            math.log((n + SMOOTHING) / (national[k] * py + SMOOTHING))
            for k, n in enumerate(facts[code])
            if n is not None
        ]
        out[code] = (
            round(math.exp(sum(logs) / len(logs)), 2) if len(logs) >= MIN_INDICATORS else None,
            len(logs),
        )
    return out


def read_extinction():
    """1 : éclairage probablement éteint en cœur de nuit ; 0 : pas d'extinction détectée ; None : non détectable."""
    db = sqlite3.connect(SRC / "extinction.gpkg")
    out = {}
    for code, off, back, cls in db.execute(
        "select code_insee, d_extinct, d_abandon, changes_EP from vecteur_extinction_communes"
    ):
        last = lambda s: max((s or "").replace(";", ",").split(",")).strip()
        out[code] = None if cls == "HT" else int(bool(off) and last(off) > last(back))
    return out


def parse_gpkg(blob):
    """Géométrie GeoPackage (MultiPolygon WKB) -> polygones [[lat*1e4, lng*1e4, ...] par anneau]."""
    envelope = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(blob[3] >> 1) & 7]
    pos = 8 + envelope

    def u32():
        nonlocal pos
        v = struct.unpack_from("<I", blob, pos)[0]
        pos += 4
        return v

    def polygon():
        nonlocal pos
        rings = []
        for _ in range(u32()):
            n = u32()
            xy = struct.unpack_from(f"<{2 * n}d", blob, pos)
            pos += 16 * n
            ring = []
            for i in range(n):
                p = (round(xy[2 * i + 1] * 1e4), round(xy[2 * i] * 1e4))
                if not ring or ring[-1] != p:
                    ring.append(p)
            if len(ring) >= 4:
                rings.append(ring)
        return rings

    pos += 1
    kind = u32()
    if kind == 3:
        return [polygon()]
    assert kind == 6, kind
    polys = []
    for _ in range(u32()):
        pos += 5
        polys.append(polygon())
    return [p for p in polys if p]


def delta(ring):
    """Codage par différences, plus compact une fois compressé."""
    out, prev = [], (0, 0)
    for p in ring:
        out += [p[0] - prev[0], p[1] - prev[1]]
        prev = p
    return out


def cells_chunk(rows):
    by_epsg = defaultdict(list)
    for r in rows:
        by_epsg[EPSG.get(dept_of(r[0]), 2154)].append(r)
    acc = defaultdict(lambda: [0, 0, 0])
    codes = defaultdict(Counter)
    for epsg, rs in by_epsg.items():
        lng, lat = Transformer.from_crs(epsg, 4326, always_xy=True).transform([r[1] for r in rs], [r[2] for r in rs])
        for (com, _x, _y, n, shops, bars), la, lo in zip(rs, lat, lng):
            if not math.isfinite(la):
                continue
            c = h3.latlng_to_cell(la, lo, RES)
            a = acc[c]
            a[0] += n
            a[1] += shops
            a[2] += bars
            if is_district(com):
                codes[c][com] += n
    return dict(acc), dict(codes)


# Projection locale des coordonnées Sirene outre-mer (Lambert 93 ailleurs).
EPSG = {"971": 5490, "972": 5490, "977": 5490, "978": 5490, "973": 2972, "974": 2975, "975": 4467, "976": 4471}


def read_places():
    q = duckdb.sql
    # Commerces, restaurants, hôtels et bars : seulement ceux qui ont une enseigne ou des salariés.
    rows = q(f"""
      with e as (
        select codeCommuneEtablissement com,
          round(try_cast(coordonneeLambertAbscisseEtablissement as double) / 20) * 20 x,
          round(try_cast(coordonneeLambertOrdonneeEtablissement as double) / 20) * 20 y,
          activitePrincipaleEtablissement ape,
          (caractereEmployeurEtablissement = 'O' or enseigne1Etablissement is not null
            or denominationUsuelleEtablissement is not null) open
        from read_parquet('{SRC}/etab.parquet') where etatAdministratifEtablissement = 'A')
      select com, x, y, count(*)::int,
        coalesce(sum((open and (regexp_matches(ape, '^47\\.[1-7]') or ape in ('56.10A','56.10B','56.10C','56.30Z','55.10Z')))::int), 0)::int,
        coalesce(sum((open and ape = '56.30Z')::int), 0)::int
      from e where x is not null and y is not null and com is not null group by all""").fetchall()
    print(len(rows), "adresses d'activité regroupées")
    chunks = [rows[i : i + 200_000] for i in range(0, len(rows), 200_000)]
    acc = defaultdict(lambda: [0, 0, 0, 0, 0])  # établissements, commerces, bars, arrêts, gare
    codes = defaultdict(Counter)
    with Pool() as pool:
        for a, c in pool.imap_unordered(cells_chunk, chunks):
            for k, v in a.items():
                for i in range(3):
                    acc[k][i] += v[i]
            for k, v in c.items():
                codes[k].update(v)
    stops = q(f"""
      with s as (select try_cast(stop_lat as double) la, try_cast(stop_lon as double) lo, stop_id, coalesce(location_type,'0') lt
        from read_csv('{SRC}/stops.csv', all_varchar=true, header=true, ignore_errors=true))
      select round(la,4), round(lo,4),
        max(regexp_matches(stop_id, 'OCE(Train|TGV|INTERCITES|OUIGO|ICE|Lyria|TramTrain)')::int)
      from s where la between -60 and 60 and lo is not null and la <> 0 and lt = '0' group by 1, 2""").fetchall()
    for la, lo, rail in stops:
        a = acc[h3.latlng_to_cell(la, lo, RES)]
        a[3] += 1
        a[4] = max(a[4], rail or 0)
    return acc, codes


def district_cells(polygons, codes, prefix):
    """Arrondissement de chaque cellule de Paris ou Lyon : celui de la majorité des adresses, sinon celui du voisin."""
    cells = set()
    for rings in polygons:
        ll = [[(la / 1e4, lo / 1e4) for la, lo in ring] for ring in rings]
        cells.update(h3.polygon_to_cells(h3.LatLngPoly(ll[0], *ll[1:]), RES))
    out = {}
    for c in cells:
        own = Counter({k: n for k, n in codes.get(c, {}).items() if k.startswith(prefix)})
        if sum(own.values()) >= 5:
            out[c] = own.most_common(1)[0][0]
    while len(out) < len(cells):
        added = {}
        for c in cells - out.keys():
            near = Counter(out[x] for x in h3.grid_ring(c, 1) if x in out)
            if near:
                added[c] = near.most_common(1)[0][0]
        if not added:
            break
        out.update(added)
    return out


def main():
    index = read_index()
    extinction = read_extinction()
    acc, codes = read_places()
    db = sqlite3.connect(SRC / "contours.gpkg")
    names = dict(db.execute("select insee_dep, nom from departement"))
    communes = defaultdict(list)
    boxes = {}
    districts = {}
    for code, name, blob in db.execute("select insee_com, nom, geom from commune order by insee_com"):
        polys = parse_gpkg(blob)
        idx, published = index.get(code, (None, 0))
        d = dept_of(code)
        communes[d].append([code, name, idx, published, extinction.get(code), [[delta(r) for r in p] for p in polys]])
        lats = [p[0] for poly in polys for p in poly[0]]
        lngs = [p[1] for poly in polys for p in poly[0]]
        b = [min(lats) / 1e4, min(lngs) / 1e4, max(lats) / 1e4, max(lngs) / 1e4]
        o = boxes.get(d)
        boxes[d] = b if not o else [min(o[0], b[0]), min(o[1], b[1]), max(o[2], b[2]), max(o[3], b[3])]
        if code in ("75056", "69123"):
            cells = district_cells(polys, codes, "751" if code == "75056" else "6938")
            districts[d] = {
                "commune": code,
                "areas": [[c, district_name(c), *index.get(c, (None, 0))] for c in sorted(index) if dept_of(c) == d and is_district(c)],
                "cells": cells,
            }
        elif code == "13055":
            # À Marseille, l'arrondissement vient des contours officiels des quartiers (marseille-quartiers.json).
            districts[d] = {
                "commune": code,
                "areas": [[c, district_name(c), *index.get(c, (None, 0))] for c in sorted(index) if c.startswith("132")],
                "cells": {},
            }

    # Cellules rangées par département : celui dont la boîte les contient ; le serveur filtre par contour.
    by_dept = defaultdict(dict)
    for c, a in acc.items():
        la, lo = h3.cell_to_latlng(c)
        for d, b in boxes.items():
            if b[0] <= la <= b[2] and b[1] <= lo <= b[3]:
                by_dept[d][c] = a
    OUT.mkdir(parents=True, exist_ok=True)
    kept = 0
    for d, list_ in communes.items():
        inside = by_dept[d]
        polys = [(c[5]) for c in list_]
        cells = keep_inside(inside, polys)
        kept += len(cells)
        data = {
            "code": d,
            "name": names.get(d, d),
            "bbox": boxes[d],
            "communes": list_,
            # [cellule, établissements, commerces, bars, arrêts, gare] ; l'identifiant H3 perd son préfixe commun « 89 »
            # et ses « f » de fin.
            "cells": [[c[2:].rstrip("f"), *cells[c]] for c in sorted(cells)],
            "districts": districts.get(d) and {
                **districts[d],
                "cells": {c[2:].rstrip("f"): k for c, k in sorted(districts[d]["cells"].items())},
            },
        }
        raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
        (OUT / f"{d}.json.gz").write_bytes(gzip.compress(raw, 9, mtime=0))
    (OUT / "index.json").write_text(json.dumps(dict(sorted(boxes.items()))) + "\n")
    print(len(communes), "départements,", kept, "cellules avec activité,",
          sum(f.stat().st_size for f in OUT.glob("*.json.gz")) // 1000, "ko")


def keep_inside(cells, communes):
    """Retire les cellules du rectangle qui sont hors du département, à l'aide d'une grille large des communes."""
    wanted = set()
    for polys in communes:
        for rings in polys:
            pts, la, lo = [], 0, 0
            r = rings[0]
            for i in range(0, len(r), 2):
                la += r[i]
                lo += r[i + 1]
                pts.append((la / 1e4, lo / 1e4))
            wanted.update(h3.polygon_to_cells(h3.LatLngPoly(pts), RES))
    return {c: v for c, v in cells.items() if c in wanted}


if __name__ == "__main__":
    main()
