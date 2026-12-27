#!/usr/bin/env python3
"""
Pays-Bas, par quartier (buurt). Produit apps/server/data/pays/NL/.

Usage : python3 pays_bas.py <lieux-NL.parquet>
Dépendances : pip install h3 pyarrow shapely
  chiffres : politie / CBS, table 47018NED (dataderden.cbs.nl), CC BY 4.0
  contours et population : CBS Wijken en Buurten 2026 et 2025 (api.pdok.nl), CC BY 4.0
  lieux : python3 lieux.py <dossier> NL 50.7 3.3 53.6 7.3

Les fiches de quartier de CBS contiennent aussi l'origine et les revenus des habitants : seul le nombre d'habitants est lu.
"""
import json
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import h3
from shapely import STRtree
from shapely.geometry import Point, shape

import commun

YEARS = (2023, 2024, 2025)
# Violences et violences sexuelles ; vols avec violence dans la rue ; vols à la tire. Comme au Royaume-Uni.
INDICATORS = {"1.4.1": 0, "1.4.3": 0, "1.4.5": 0, "1.4.6": 1, "1.2.4": 2}


def get(url):
    with urllib.request.urlopen(url, timeout=120) as r:
        return json.load(r)


def crimes(kind_year):
    kind, year = kind_year
    where = f"SoortMisdrijf eq '{kind.ljust(6)}' and Perioden eq '{year}JJ00' and startswith(WijkenEnBuurten,'BU')"
    query = urllib.parse.urlencode({"$format": "json", "$filter": where, "$select": "WijkenEnBuurten,GeregistreerdeMisdrijven_1"})
    url = f"https://dataderden.cbs.nl/ODataFeed/OData/47018NED/TypedDataSet?{query}"
    out = []
    while url:
        page = get(url)
        out += [(r["WijkenEnBuurten"].strip(), INDICATORS[kind], r["GeregistreerdeMisdrijven_1"] or 0) for r in page["value"]]
        url = page.get("odata.nextLink")
    return out


def neighbourhoods(year):
    url = f"https://api.pdok.nl/cbs/wijken-en-buurten-{year}/ogc/v1/collections/buurten/items?f=json&limit=1000"
    out = []
    while url:
        page = get(url)
        out += page["features"]
        url = next((link["href"] for link in page["links"] if link["rel"] == "next"), None)
    return out


def main():
    with ThreadPoolExecutor(6) as pool:
        counts = pool.map(crimes, [(k, y) for k in INDICATORS for y in YEARS])
        now, before = pool.map(neighbourhoods, (2026, 2025))
        counts = [x for part in counts for x in part]
    by_place = defaultdict(lambda: [0, 0, 0])
    for code, k, n in counts:
        by_place[code][k] += n

    land = [f for f in now if f["properties"]["water"] == "NEE" and f["geometry"]]
    polygons = [shape(f["geometry"]) for f in land]
    codes = [f["properties"]["bu_code"] for f in land]
    town = {f["properties"]["bu_code"]: f["properties"]["gm_code"] for f in land}
    names = {f["properties"]["gm_code"]: f["properties"]["gm_naam"] for f in land}
    print(len(codes), "quartiers,", len(names), "communes ;", sum(c in by_place for c in codes), "quartiers avec chiffres")
    tree = STRtree(polygons)

    # Population 2025, rattachée aux communes de 2026 par la position du quartier.
    people = defaultdict(float)
    for f in before:
        n = f["properties"]["aantal_inwoners"]
        if n > 0 and f["geometry"]:
            people[town[codes[tree.nearest(shape(f["geometry"]).representative_point())]]] += n
    print(round(sum(people.values())), "habitants")

    per_town = defaultdict(lambda: [0, 0, 0])
    for code, f in by_place.items():
        if code in town:
            for k in range(3):
                per_town[town[code]][k] += f[k]
    index = commun.area_index({t: f for t, f in per_town.items() if people[t]}, {t: len(YEARS) * people[t] for t in per_town})
    areas = {t: (names[t], index.get(t)) for t in names}
    for t in ("GM0363", "GM0599", "GM0518", "GM0344"):
        print(" ", areas[t], per_town[t], round(people[t]))

    activity = commun.read_places(sys.argv[1])
    cells = list(activity)
    points = [Point(*reversed(h3.cell_to_latlng(c))) for c in cells]
    place_of = {c: codes[i] for c, p, i in zip(cells, points, tree.nearest(points)) if polygons[i].distance(p) < 0.03}
    activity = {c: a for c, a in activity.items() if c in place_of}
    # Un quartier fait souvent plusieurs cellules : ses faits sont répartis selon l'activité de chacune.
    weight = defaultdict(float)
    for c, b in place_of.items():
        weight[b] += activity[c][0] + 1
    facts = {c: [n * (activity[c][0] + 1) / weight[b] for n in by_place[b]] for c, b in place_of.items() if b in by_place}
    commun.write(
        "NL",
        {
            "name": "Pays-Bas",
            "measured": True,
            "sources": [
                {"label": "Politie et CBS, faits enregistrés 2023-2025 par quartier (CC BY 4.0)", "url": "https://data.politie.nl/#/Politie/nl/dataset/47018NED/table"},
                {"label": "CBS et Kadaster, contours et population des quartiers (CC BY 4.0)", "url": "https://www.cbs.nl/nl-nl/dossier/nederland-regionaal/geografische-data"},
                {"label": "Overture Maps, commerces et bars (décembre 2026)", "url": "https://docs.overturemaps.org/attribution"},
            ],
        },
        activity,
        facts,
        {c: town[b] for c, b in place_of.items()},
        areas,
    )


if __name__ == "__main__":
    main()
