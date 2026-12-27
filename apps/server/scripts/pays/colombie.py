#!/usr/bin/env python3
"""
Colombie, par municipalité. Produit apps/server/data/pays/CO/.

Usage : python3 colombie.py <lieux-CO.parquet>
Dépendances : pip install h3 pyarrow shapely
  chiffres, contours et population : www.datos.gov.co (téléchargés par ce script), licence CC BY-SA 4.0.
  Le résultat est une adaptation : le dossier data/pays/CO est donc lui aussi sous CC BY-SA 4.0.
  lieux : python3 lieux.py <dossier> CO -4.3 -82 13.5 -66.8

La police ne publie que la municipalité : à l'intérieur, les différences viennent du type de lieu (estimation).
"""
import json
import sys
import urllib.parse
import urllib.request
from collections import defaultdict

import h3
from shapely import STRtree
from shapely.geometry import Point, shape

import commun

YEARS = (2023, 2024, 2025)
COUNTRY_PEOPLE = 52_700_000


def get(dataset, fmt="json", **query):
    q = urllib.parse.urlencode({f"${k}": v for k, v in {"limit": 50000, **query}.items()})
    with urllib.request.urlopen(f"https://www.datos.gov.co/resource/{dataset}.{fmt}?{q}", timeout=90) as r:
        return json.load(r)


def main():
    period = f"fecha_hecho >= '{YEARS[0]}-01-01' and fecha_hecho < '{YEARS[-1] + 1}-01-01'"
    facts = defaultdict(lambda: [0, 0, 0])
    # Vols à la personne et violences sexuelles : ministère de la Défense.
    for k, dataset in ((0, "4rxi-8m8d"), (1, "bz43-8ahq")):
        for r in get(dataset, select="cod_muni, sum(cantidad) as n", where=period, group="cod_muni"):
            facts[r["cod_muni"].zfill(5)][k] += int(r["n"])
    # Coups et blessures volontaires : police nationale, hors accidents de la route. Dates en jj/mm/aaaa.
    years = " or ".join(f"fecha_hecho like '%/{y}'" for y in YEARS)
    kinds = defaultdict(int)
    for r in get("72sg-cybi", select="codigo_dane, descripci_n_conducta as c, sum(cantidad::number) as n", where=years, group="codigo_dane, c"):
        kinds[r["c"]] += int(r["n"])
        if "TRANSITO" not in r["c"].upper() and "TRÁNSITO" not in r["c"].upper() and "CULPOSAS" not in r["c"].upper():
            facts[r["codigo_dane"].zfill(8)[:5]][2] += int(r["n"])
    print(dict(kinds))

    # La population publiée par municipalité ici est celle des 5-16 ans : ramenée à la population du pays.
    young = defaultdict(list)
    for r in get("nudc-7mev", select="c_digo_municipio as c, poblaci_n_5_16 as n", where="a_o in ('2023','2024','2025')"):
        if r.get("n"):
            young[r["c"].zfill(5)].append(float(r["n"]))
    young = {c: sum(v) / len(v) for c, v in young.items()}
    ratio = COUNTRY_PEOPLE / sum(young.values())

    shapes = get("nr49-4vwb", "geojson", select="municipio, departamen, cod_dane_m, simplify_preserve_topology(the_geom, 0.001) as the_geom")["features"]
    names, polygons, codes = {}, [], []
    for f in shapes:
        code = f["properties"]["cod_dane_m"].split(".")[0].zfill(5)
        names[code] = f["properties"]["municipio"].title()
        if f["geometry"]:
            polygons.append(shape(f["geometry"]))
            codes.append(code)
    known = {c for c in names if c in young and c in facts}
    print(len(names), "municipalités,", len(known), "avec chiffres et population ; sans :", sorted(names[c] for c in names.keys() - known)[:20])
    index = commun.area_index({c: facts[c] for c in known}, {c: len(YEARS) * ratio * young[c] for c in known})
    areas = {c: (names[c], index.get(c)) for c in names}
    for c in ("11001", "05001", "76001", "08001", "13001", "47001"):
        print(" ", areas[c], facts[c], round(ratio * young[c]))

    activity = commun.read_places(sys.argv[1])
    tree = STRtree(polygons)
    cells = list(activity)
    points = [Point(*reversed(h3.cell_to_latlng(c))) for c in cells]
    near = tree.nearest(points)
    # Un lieu à plus d'environ 5 km de tout contour est mal placé (en mer, à l'étranger) : écarté.
    area_of = {c: codes[i] for c, p, i in zip(cells, points, near) if polygons[i].distance(p) < 0.05}
    activity = {c: a for c, a in activity.items() if c in area_of}
    commun.write(
        "CO",
        {
            "name": "Colombie",
            "measured": False,
            "sources": [
                {"label": "Policía Nacional et Ministerio de Defensa de Colombie, faits enregistrés 2023-2025 par municipalité (CC BY-SA 4.0)", "url": "https://www.datos.gov.co/d/4rxi-8m8d"},
                {"label": "UPRA et Ministerio de Educación, contours et population des municipalités (CC BY-SA 4.0)", "url": "https://www.datos.gov.co/d/nr49-4vwb"},
                {"label": "Overture Maps, commerces et bars (décembre 2026)", "url": "https://docs.overturemaps.org/attribution"},
            ],
        },
        activity,
        {},
        area_of,
        areas,
    )


if __name__ == "__main__":
    main()
