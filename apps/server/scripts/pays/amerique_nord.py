#!/usr/bin/env python3
"""
Villes d'Amérique du Nord dont la police publie des faits localisés. Produit data/pays/US/ et data/pays/CA/.

Usage : python3 amerique_nord.py <dossier contenant lieux-US.parquet et lieux-CA.parquet>
Dépendances : pip install h3 pyarrow shapely
  New York : NYPD Complaint Data Historic (NYC Open Data)
  Chicago  : Crimes - 2001 to Present (Chicago Police Department) ; conditions : ne jamais chercher l'adresse exacte
  Toronto  : Major Crime Indicators (Toronto Police Service), Open Government Licence – Ontario
  population : US Census Bureau, estimations 2025 ; Toronto Police Service
  lieux : python3 lieux.py <dossier> US 40.45 -74.3 40.95 -73.65 41.6 -87.95 42.05 -87.5
          python3 lieux.py <dossier> CA 43.55 -79.65 43.87 -79.1

Ces pays n'ont pas de base nationale par quartier : la moyenne du pays vient des taux nationaux officiels.
"""
import csv
import io
import json
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import h3
from shapely import STRtree
from shapely.geometry import Point, shape

import commun

FOLDER = Path(sys.argv[1])
YEARS = 3
PERIOD = "{0} >= '2023-01-01' and {0} < '2026-01-01'"
# Taux pour 100 000 habitants, moyenne 2024-2025. [vols avec violence, violences]
# FBI, UCR Summary of Reported Crimes in the Nation 2025 : 61,0 et 49,4 ; violences aggravées 257,6 et 238,0.
UNITED_STATES = [55.2e-5, 247.8e-5]
# Statistique Canada, Le Quotidien, 22 juillet 2026 : 59 et 55 ; voies de fait (niveaux 1 à 3) 751 et 752.
CANADA = [57e-5, 751.5e-5]
CENSUS = "https://www2.census.gov/programs-surveys/popest/datasets/2020-2025"
TORONTO = "https://services.arcgis.com/S9th0jAJ7bqgIRjw/ArcGIS/rest/services"


def fetch(url, **query):
    with urllib.request.urlopen(url + ("?" + urllib.parse.urlencode(query) if query else ""), timeout=120) as r:
        return r.read()


def soql(url, **query):
    return json.loads(fetch(url, **{f"${k}": v for k, v in {"limit": 500000, **query}.items()}))


def add(facts, lat, lng, k, n):
    facts[h3.latlng_to_cell(float(lat), float(lng), commun.RES)][k] += n


def census(path, **match):
    for r in csv.DictReader(io.StringIO(fetch(f"{CENSUS}/{path}").decode("latin1"))):
        if all(r[k] == v for k, v in match.items()):
            return int(r["POPESTIMATE2025"])
    raise KeyError(match)


def united_states():
    boroughs = {"BRONX": ("Bronx", "005"), "BROOKLYN": ("Brooklyn", "047"), "MANHATTAN": ("Manhattan", "061"),
                "QUEENS": ("Queens", "081"), "STATEN ISLAND": ("Staten Island", "085")}
    facts, votes = defaultdict(lambda: [0, 0]), defaultdict(lambda: defaultdict(int))
    totals = defaultdict(lambda: [0, 0])
    rows = soql(
        "https://data.cityofnewyork.us/resource/qgea-i56i.json",
        select="boro_nm, ofns_desc, latitude, longitude, count(*) as n",
        where=PERIOD.format("cmplnt_fr_dt") + " and ofns_desc in ('ROBBERY', 'FELONY ASSAULT') and latitude is not null",
        group="boro_nm, ofns_desc, latitude, longitude",
    )
    for r in rows:
        if r["boro_nm"] not in boroughs or float(r["latitude"]) < 40:
            continue
        name, k, n = boroughs[r["boro_nm"]][0], int(r["ofns_desc"] != "ROBBERY"), int(r["n"])
        add(facts, r["latitude"], r["longitude"], k, n)
        votes[h3.latlng_to_cell(float(r["latitude"]), float(r["longitude"]), commun.RES)][name] += n
        totals[name][k] += n
    people = {name: census("counties/totals/co-est2025-alldata.csv", STATE="36", COUNTY=code) for name, code in boroughs.values()}

    # Codes FBI : 03 vol avec violence, 04A et 04B violences aggravées, soit la définition du taux national.
    rows = soql(
        "https://data.cityofchicago.org/resource/ijzp-q8t2.json",
        select="fbi_code, latitude, longitude, count(*) as n",
        where=PERIOD.format("date") + " and fbi_code in ('03', '04A', '04B') and latitude is not null",
        group="fbi_code, latitude, longitude",
    )
    for r in rows:
        k, n = int(r["fbi_code"] != "03"), int(r["n"])
        add(facts, r["latitude"], r["longitude"], k, n)
        votes[h3.latlng_to_cell(float(r["latitude"]), float(r["longitude"]), commun.RES)]["Chicago"] += n
        totals["Chicago"][k] += n
    people["Chicago"] = census("cities/totals/sub-est2025_17.csv", SUMLEV="162", NAME="Chicago city")

    index = commun.area_index(totals, {a: YEARS * people[a] for a in totals}, UNITED_STATES)
    for a in totals:
        print(" ", a, totals[a], people[a], index[a])
    activity = commun.keep_near(commun.read_places(FOLDER / "lieux-US.parquet"), facts)
    area_of = {}
    for c in set(activity) | set(facts):
        for k in range(4):
            near = defaultdict(int)
            for x in h3.grid_ring(c, k) if k else [c]:
                for a, n in votes.get(x, {}).items():
                    near[a] += n
            if near:
                area_of[c] = max(near, key=near.get)
                break
    commun.write(
        "US",
        {
            "name": "États-Unis",
            "measured": True,
            "gaps": "seules New York et Chicago sont couvertes.",
            "sources": [
                {"label": "NYPD, plaintes enregistrées 2023-2025 (NYC Open Data)", "url": "https://data.cityofnewyork.us/d/qgea-i56i"},
                {"label": "Chicago Police Department, faits enregistrés 2023-2025, lieux arrondis au pâté de maisons", "url": "https://data.cityofchicago.org/d/ijzp-q8t2"},
                {"label": "FBI, taux nationaux 2024-2025 ; US Census Bureau, population 2025", "url": "https://cde.ucr.cjis.gov/"},
                {"label": "Overture Maps, commerces et bars (décembre 2026)", "url": "https://docs.overturemaps.org/attribution"},
            ],
        },
        activity,
        facts,
        area_of,
        {a: (a, index[a]) for a in totals},
        {name: "New York" for name, _code in boroughs.values()},
    )


def canada():
    layer = f"{TORONTO}/Neighbourhood_Crime_Rates_Open_Data/FeatureServer/0/query"
    hoods = json.loads(fetch(layer, where="1=1", outFields="AREA_NAME,HOOD_ID,POPULATION_2025", outSR=4326, f="geojson"))["features"]
    polygons = [shape(f["geometry"]) for f in hoods]
    names = [f["properties"]["AREA_NAME"] for f in hoods]
    people = {f["properties"]["AREA_NAME"]: f["properties"]["POPULATION_2025"] for f in hoods}
    tree = STRtree(polygons)

    points = f"{TORONTO}/Major_Crime_Indicators_Open_Data/FeatureServer/0/query"
    where = "OCC_YEAR in ('2023','2024','2025') and CSI_CATEGORY in ('Assault','Robbery')"
    total = json.loads(fetch(points, where=where, returnCountOnly="true", f="json"))["count"]

    def page(offset):
        q = dict(where=where, outFields="CSI_CATEGORY,LAT_WGS84,LONG_WGS84", returnGeometry="false", orderByFields="OBJECTID")
        return json.loads(fetch(points, **q, resultOffset=offset, resultRecordCount=2000, f="json"))["features"]

    with ThreadPoolExecutor(6) as pool:
        rows = [f["attributes"] for part in pool.map(page, range(0, total, 2000)) for f in part]
    assert len(rows) == total, (len(rows), total)
    facts, totals, lost = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0]), 0
    for r in rows:
        if not r["LAT_WGS84"] or r["LAT_WGS84"] < 40:
            lost += 1
            continue
        k = int(r["CSI_CATEGORY"] == "Assault")
        add(facts, r["LAT_WGS84"], r["LONG_WGS84"], k, 1)
        totals[names[tree.nearest(Point(r["LONG_WGS84"], r["LAT_WGS84"]))]][k] += 1
    print("Toronto :", total, "faits, dont", lost, "sans position ;", sum(people.values()), "habitants")
    index = commun.area_index({a: totals[a] for a in people}, {a: YEARS * people[a] for a in people}, CANADA)
    activity = commun.read_places(FOLDER / "lieux-CA.parquet")
    cells = list(set(activity) | set(facts))
    at = [Point(*reversed(h3.cell_to_latlng(c))) for c in cells]
    area_of = {c: names[i] for c, p, i in zip(cells, at, tree.nearest(at)) if polygons[i].distance(p) < 0.003}
    commun.write(
        "CA",
        {
            "name": "Canada",
            "measured": True,
            "gaps": "seule Toronto est couverte.",
            "sources": [
                {"label": "Toronto Police Service, faits enregistrés 2023-2025. Contains information licensed under the Open Government Licence – Ontario.", "url": "https://data.torontopolice.on.ca/"},
                {"label": "Statistique Canada, taux nationaux 2024-2025", "url": "https://www150.statcan.gc.ca/n1/daily-quotidien/260722/dq260722a-fra.htm"},
                {"label": "Overture Maps, commerces et bars (décembre 2026)", "url": "https://docs.overturemaps.org/attribution"},
            ],
        },
        {c: a for c, a in activity.items() if c in area_of},
        {c: f for c, f in facts.items() if c in area_of},
        area_of,
        {a: (a, index[a]) for a in people},
        {a: "Toronto" for a in people},
    )


if __name__ == "__main__":
    united_states()
    canada()
