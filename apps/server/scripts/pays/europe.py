#!/usr/bin/env python3
"""
Espagne, Norvège, Finlande et Irlande. Produit apps/server/data/pays/<code>/.

Usage : python3 europe.py <dossier des lieux> [ES] [NO] [FI] [IE]
Dépendances : pip install h3 pyarrow shapely pyproj pyshp
  Chiffres, population et contours officiels : téléchargés par ce script (sources et licences dans SOURCES).
  Lieux, dans le dossier donné : python3 lieux.py <dossier> ES 35.1 -9.4 43.9 4.5 27.5 -18.3 29.5 -13.3
                                 python3 lieux.py <dossier> NO 57.8 4 71.3 31.5
                                 python3 lieux.py <dossier> FI 59.6 19 70.2 31.7
                                 python3 lieux.py <dossier> IE 51.3 -10.8 55.5 -5.9

Aucun de ces pays ne publie de position plus fine que la commune ou le district : à l'intérieur, les différences viennent
du type de lieu (estimation), comme en France.
"""
import csv
import io
import json
import sys
import urllib.request
import zipfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from shapely import transform
from shapely.geometry import shape

import commun

OVERTURE = {"label": "Overture Maps, commerces et bars (décembre 2026)", "url": "https://docs.overturemaps.org/attribution"}


def get(url, body=None):
    data = json.dumps(body).encode() if body else None
    headers = {"Content-Type": "application/json"} if body else {}
    with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=300) as r:
        return r.read()


def table(url, **codes):
    """Table PxWeb (Norvège, Finlande) : {(codes, dans l'ordre demandé): valeur}. Une valeur masquée est absente."""
    query = [{"code": c, "selection": {"filter": "all" if v == "*" else "item", "values": [v] if v == "*" else v}} for c, v in codes.items()]
    t = json.loads(get(url, {"query": query, "response": {"format": "json-stat2"}}))
    keys = [()]
    for name in t["id"]:
        index = t["dimension"][name]["category"]["index"]
        order = sorted(index, key=index.get) if isinstance(index, dict) else index
        keys = [k + ((name, c),) for k in keys for c in order]
    return {tuple(dict(k)[c] for c in codes): v for k, v in zip(keys, t["value"]) if v is not None}


def finish(code, name, sources, places, facts, person_years, names, polygons, codes):
    known = {c for c in names if c in facts and person_years.get(c)}
    print(name, ":", len(names), "zones,", len(known), "avec chiffres ; sans :", sorted(names[c] for c in names.keys() - known)[:20])
    index = commun.area_index({c: facts[c] for c in known}, person_years)
    areas = {c: (names[c], index.get(c)) for c in names}
    for c in sorted(known, key=person_years.get)[-6:]:
        print("  ", *areas[c], [round(f) for f in facts[c]], round(person_years[c]))
    activity, area_of = commun.assign(commun.read_places(places / f"lieux-{code}.parquet"), polygons, codes)
    commun.write(code, {"name": name, "measured": False, "sources": [*sources, OVERTURE]}, activity, {}, area_of, areas)


def spain(places):
    """Vols avec violence, blessures volontaires, vols simples. Communes de plus de 20 000 habitants ; ailleurs, le reste de la province."""
    import pyproj
    import shapefile

    kinds = {"6.": 0, "3.": 1, "8.": 2}
    counts = defaultdict(lambda: [0, 0, 0])
    published = defaultdict(set)
    # Bilans annuels : 2025 (avec 2024 révisé), puis 2023 (publié avec 2024).
    for file, years in (("1509012", ("2024", "2025")), ("1409012", ("2023",))):
        text = get(f"https://estadisticasdecriminalidad.ses.mir.es/sec/jaxiPx/files/_px/es/csv_bdsc/DatosBalanceAnt/l0/{file}.csv_bdsc").decode("utf-8-sig")
        for r in csv.DictReader(io.StringIO(text), delimiter=";"):
            kind = kinds.get(r["Tipología penal"].split(" ")[0])
            if kind is not None and r["Periodos:"].startswith("enero-") and r["Periodos:"][-4:] in years:
                place = " ".join(r["Geografía"].split())
                published[place[:5]].add(r["Periodos:"][-4:])
                counts[place][kind] += int(r["Total"].replace(".", "") or 0)

    people = defaultdict(dict)
    names = {}
    for r in csv.DictReader(io.StringIO(get("https://www.ine.es/jaxiT3/files/t/csv_bdsc/29005.csv").decode("utf-8-sig")), delimiter=";"):
        code, _, label = r["Municipios"].partition(" ")
        if r["Sexo"] == "Total" and r["Periodo"] in ("2023", "2024", "2025") and code.isdigit() and len(code) == 5:
            people[code][r["Periodo"]] = int(r["Total"].replace(".", "") or 0)
            # « Hospitalet de Llobregat, L' » -> « L'Hospitalet de Llobregat »
            base, _, article = label.partition(", ")
            names[code] = f"{article}{'' if article.endswith(chr(39)) else ' '}{base}" if article else label
    single = {
        "ASTURIAS (PRINCIPADO DE)": "33", "BALEARS (ILLES)": "07", "CANTABRIA": "39", "MADRID (COMUNIDAD DE)": "28", "MURCIA (REGION DE)": "30",
        "NAVARRA (COMUNIDAD FORAL DE)": "31", "RIOJA (LA)": "26", "CIUDAD AUTÓNOMA DE CEUTA": "51", "CIUDAD AUTÓNOMA DE MELILLA": "52",
    }
    # Le tableau donne chaque province avant ses communes.
    province, towns, province_name = {}, {}, {}
    order = list(counts)
    for i, place in enumerate(order):
        if place[:5].isdigit():
            towns[place[:5]] = counts[place]
        elif place in single:
            province[single[place]] = counts[place]
            province_name[single[place]] = place.split(" (")[0].title()
        elif place.startswith("Provincia de "):
            code = next(p[:2] for p in order[i + 1 :] if p[:5].isdigit())
            province[code] = counts[place]
            province_name[code] = place[13:].split("/")[0].split(" (")[0].title()
    # Ceuta et Melilla : une seule commune, égale à la province.
    towns = {c: f for c, f in towns.items() if c in people}
    facts, person_years, labels, area = {}, {}, {}, {}
    for code in people:
        area[code] = code if code in towns else code[:2]
    for code, f in towns.items():
        facts[code], labels[code] = f, names[code]
        person_years[code] = sum(n for y, n in people[code].items() if y in published[code])
    for p, f in province.items():
        if all(c in towns for c in people if c[:2] == p):
            continue
        inside = [t for c, t in towns.items() if c[:2] == p]
        facts[p] = [max(0, f[k] - sum(t[k] for t in inside)) for k in range(3)]
        # Quelques communes n'ont leur propre ligne que depuis 2024 : avant, elles comptent dans le reste de la province.
        person_years[p] = sum(n for c, by_year in people.items() if c[:2] == p for y, n in by_year.items() if y not in published[c])
        labels[p] = f"{province_name[p]} (autres communes)"
    print(len(province), "provinces,", len(towns), "communes publiées")

    archive = zipfile.ZipFile(io.BytesIO(get("https://www.ine.es/prodyser/cartografia/seccionado_2024.zip")))
    part = lambda ext: io.BytesIO(archive.read(next(n for n in archive.namelist() if n.endswith(ext))))
    reader = shapefile.Reader(shp=part(".shp"), dbf=part(".dbf"), shx=part(".shx"))
    to_degrees = pyproj.Transformer.from_crs(25830, 4326, always_xy=True).transform
    polygons, codes = [], []
    for s in reader.iterShapeRecords(fields=["CUMUN"]):
        polygons.append(transform(shape(s.shape.__geo_interface__).simplify(20), to_degrees, interleaved=False))
        codes.append(area.get(s.record["CUMUN"], s.record["CUMUN"][:2]))
    finish("ES", "Espagne", [
        {"label": "Source des données : Portal Estadístico de Criminalidad, Ministerio del Interior, bilans 2023-2025", "url": "https://estadisticasdecriminalidad.ses.mir.es"},
        {"label": "Instituto Nacional de Estadística, population et sections de recensement (CC BY 4.0)", "url": "https://www.ine.es"},
    ], places, facts, person_years, labels, polygons, codes)


def norway(places):
    """Violences et vols, moyenne annuelle 2024-2025, par commune où le fait a eu lieu."""
    outlines = json.loads(get("https://ws.geonorge.no/kommuneinfo/v1/kommuner"))
    names = {k["kommunenummer"]: k["kommunenavnNorsk"] for k in outlines}
    kinds = ["4AAAAA-4ZZZZz", "1AAAAA-1ZZZZz"]
    offences = table("https://data.ssb.no/api/v0/en/table/08487", Gjerningssted=list(names), LovbruddKrim=kinds, ContentsCode=["AnmeldteLovbrudd"], Tid=["2024-2025"])
    facts = {c: [2 * offences[(c, k, "AnmeldteLovbrudd", "2024-2025")] for k in kinds] for c in names if all((c, k, "AnmeldteLovbrudd", "2024-2025") in offences for k in kinds)}
    population = table("https://data.ssb.no/api/v0/en/table/07459", Region=list(names), ContentsCode=["Personer1"], Tid=["2024", "2025"])
    people = {c: sum(population.get((c, "Personer1", y), 0) for y in ("2024", "2025")) for c in names}
    codes = list(names)
    with ThreadPoolExecutor(8) as pool:
        polygons = list(pool.map(lambda c: shape(json.loads(get(f"https://ws.geonorge.no/kommuneinfo/v1/kommuner/{c}/omrade"))["omrade"]).simplify(0.0003), codes))
    finish("NO", "Norvège", [
        {"label": "Statistisk sentralbyrå, faits enregistrés 2024-2025 et population par commune (CC BY 4.0)", "url": "https://www.ssb.no/en/statbank/table/08487"},
        {"label": "Kartverket, contours des communes (CC BY 4.0)", "url": "https://ws.geonorge.no/kommuneinfo/v1/"},
    ], places, facts, people, names, polygons, codes)


def finland(places):
    """Vols avec violence, agressions, vols à la personne, 2023-2025, par commune où le fait a eu lieu."""
    features = json.loads(get(
        "https://geo.stat.fi/geoserver/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=vaestoalue:kunta_vaki2025"
        "&outputFormat=application/json&srsName=EPSG:4326"))["features"]
    names = {f["properties"]["kunta"]: f["properties"]["nimi"] for f in features}
    kinds, years = ["040100", "020110", "050221"], ["2023", "2024", "2025"]
    url = "https://pxdata.stat.fi/PXWeb/api/v1/en/StatFin/rpk/13kq.px"
    area = next(v for v in json.loads(get(url))["variables"] if v["text"] == "Municipality")
    listed = [c for c in names if f"KU{c}" in area["values"]]
    offences = table(url, **{"timeperiod_y": years, area["code"]: [f"KU{c}" for c in listed], "rikokset_23_20180425": kinds, "rikokset_76_20220101": ["SSS"], "contentscode": ["rikokset_lkm"]})
    facts = {c: [sum(offences.get((y, f"KU{c}", k, "SSS", "rikokset_lkm"), 0) for y in years) for k in kinds] for c in listed}
    people = {f["properties"]["kunta"]: 3 * f["properties"]["vaesto"] for f in features}
    finish("FI", "Finlande", [
        {"label": "Tilastokeskus, faits enregistrés 2023-2025, population et contours des communes (CC BY 4.0)", "url": "https://pxdata.stat.fi/PxWeb/pxweb/en/StatFin/StatFin__rpk/13kq.px"},
    ], places, facts, people, names, [shape(f["geometry"]) for f in features], [f["properties"]["kunta"] for f in features])


def ireland(places):
    """
    Vols avec violence, agressions avec blessure, vols à la personne, 2023-2025, par division de police.
    Les contours des divisions ne sont pas publiés : on les réunit par comté. Dublin (six divisions) et Cork (trois) ont donc un seul chiffre.
    """
    groups = {
        "Cavan/Monaghan": ("Cavan", "Monaghan"), "Kilkenny/Carlow": ("Kilkenny", "Carlow"), "Laois/Offaly": ("Laois", "Offaly"),
        "Roscommon/Longford": ("Roscommon", "Longford"), "Sligo/Leitrim": ("Sligo", "Leitrim"),
    }
    kinds = {"0611": 0, "0612": 0, "0613": 0, "034": 1, "0821": 2}
    read = lambda name: csv.DictReader(io.StringIO(get(f"https://ws.cso.ie/public/api.restful/PxStat.Data.Cube_API.ReadDataset/{name}/CSV/1.0/en").decode("utf-8-sig")))
    facts = defaultdict(lambda: [0, 0, 0])
    for r in read("CJQ06"):
        kind = kinds.get(r["C02480V03003"])
        if kind is not None and r["Quarter"][:4] in ("2023", "2024", "2025") and r["VALUE"]:
            division = r["Garda Division"].removesuffix(" Garda Division")
            facts["Dublin" if division.startswith("D.M.R.") else "Cork" if division.startswith("Cork") else division][kind] += int(r["VALUE"])
    county = {c: g for g, members in groups.items() for c in members}
    people = defaultdict(int)
    for r in read("FY001"):
        if r["CensusYear"] == "2022" and r["Sex"] == "Both sexes" and r["County"] != "State" and r["STATISTIC"] == "FY001C01":
            people[county.get(r["County"], r["County"])] += 3 * int(r["VALUE"])
    features = json.loads(get(
        "https://services-eu1.arcgis.com/FH5XCsx8rYXqnjF5/arcgis/rest/services/Counties___OSi_National_Statutory_Boundaries___Generalised_20m"
        "/FeatureServer/0/query?where=1%3D1&outFields=ENGLISH&outSR=4326&f=geojson"))["features"]
    codes = [county.get(f["properties"]["ENGLISH"].title(), f["properties"]["ENGLISH"].title()) for f in features]
    finish("IE", "Irlande", [
        {"label": "Central Statistics Office, faits enregistrés 2023-2025 par division de police, recensement 2022 (CC BY 4.0)", "url": "https://data.cso.ie/table/CJQ06"},
        {"label": "Tailte Éireann, contours des comtés (CC BY 4.0)", "url": "https://data-osi.opendata.arcgis.com/datasets/7ef9c5102d61424295e98505a00251ea_0"},
    ], places, dict(facts), people, {c: c for c in codes}, [shape(f["geometry"]) for f in features], codes)


COUNTRIES = {"ES": spain, "NO": norway, "FI": finland, "IE": ireland}

if __name__ == "__main__":
    for country in sys.argv[2:] or COUNTRIES:
        COUNTRIES[country](Path(sys.argv[1]))
