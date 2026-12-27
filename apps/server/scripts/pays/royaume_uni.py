#!/usr/bin/env python3
"""
Royaume-Uni : Angleterre, pays de Galles et Irlande du Nord. Produit apps/server/data/pays/GB/.

Usage : python3 royaume_uni.py <archive police.uk .zip> <lieux-GB.parquet>
Dépendances : pip install h3 pyarrow
  archive : https://policeuk-data.s3.amazonaws.com/archive/2026-10.zip (1,7 Go, 36 mois), lien donné par
            https://data.police.uk/data/archive/ ; licence Open Government Licence v3.0
  lieux   : python3 lieux.py <dossier> GB 49.8 -8.7 60.9 1.8

Trous connus, laissés en « Pas de données » :
  - Écosse : Police Scotland ne publie pas sur data.police.uk ;
  - Grand Manchester : la police locale n'est pas dans l'archive.
"""
import csv
import io
import statistics
import sys
import zipfile
from collections import Counter, defaultdict
from multiprocessing import Pool

import h3

import commun

ARCHIVE, PLACES = sys.argv[1], sys.argv[2]
YEARS = 3
INDICATORS = {"Violence and sexual offences": 0, "Robbery": 1, "Theft from the person": 2}
# Une « LSOA » est découpée pour contenir environ 1 700 habitants : leur nombre donne la population d'un district.
PEOPLE_PER_LSOA = 1700
NORTHERN_IRELAND = "Irlande du Nord"
NORTHERN_IRELAND_PEOPLE = 1_910_000
MANCHESTER = {"Bolton", "Bury", "Manchester", "Oldham", "Rochdale", "Salford", "Stockport", "Tameside", "Trafford", "Wigan"}
LONDON = {
    "Barking and Dagenham", "Barnet", "Bexley", "Brent", "Bromley", "Camden", "City of London", "Croydon", "Ealing", "Enfield",
    "Greenwich", "Hackney", "Hammersmith and Fulham", "Haringey", "Harrow", "Havering", "Hillingdon", "Hounslow", "Islington",
    "Kensington and Chelsea", "Kingston upon Thames", "Lambeth", "Lewisham", "Merton", "Newham", "Redbridge",
    "Richmond upon Thames", "Southwark", "Sutton", "Tower Hamlets", "Waltham Forest", "Wandsworth", "Westminster",
}
# Une cellule de 5 km² avec des lieux mais presque aucun fait, toutes catégories confondues, n'est pas couverte.
MIN_FACTS_PER_PLACE = 0.15
MIN_PLACES = 20


def read(name):
    force, month = name.split("/")[-1][8:-11], name[:7]
    cells, lsoas, rows = defaultdict(lambda: defaultdict(lambda: [0, 0, 0])), set(), 0
    every = Counter()
    with zipfile.ZipFile(ARCHIVE).open(name) as f:
        for r in csv.DictReader(io.TextIOWrapper(f, "utf8")):
            rows += 1
            if not r["Longitude"]:
                continue
            area = r["LSOA name"].rsplit(" ", 1)[0] if r["LSOA name"] else NORTHERN_IRELAND
            if r["LSOA code"]:
                lsoas.add((area, r["LSOA code"]))
            cell = h3.latlng_to_cell(float(r["Latitude"]), float(r["Longitude"]), commun.RES)
            every[cell] += 1
            k = INDICATORS.get(r["Crime type"])
            if k is not None:
                cells[cell][area][k] += 1
    return force, month, rows, {c: dict(a) for c, a in cells.items()}, lsoas, every


def coverage(every, activity):
    """Cellules de résolution 7 où la police publie. Décidé là où il y a assez de lieux, puis étendu au plus proche."""
    facts, places = Counter(), Counter()
    for c, n in every.items():
        facts[h3.cell_to_parent(c, 7)] += n
    for c, a in activity.items():
        places[h3.cell_to_parent(c, 7)] += a[0]
    seeds = {c: facts[c] >= MIN_FACTS_PER_PLACE * n for c, n in places.items() if n >= MIN_PLACES}
    # Un parc d'activités sans fait au milieu d'une région couverte reste couvert.
    vote = {}
    for c in seeds:
        around = [(seeds[x], places[x]) for x in h3.grid_disk(c, 2) if x in seeds]
        vote[c] = seeds[c] or sum(n for ok, n in around if ok) > 0.7 * sum(n for _ok, n in around)
    out = dict(vote)
    for c in (facts.keys() | places.keys()) - out.keys():
        for k in range(1, 12):
            near = [vote[x] for x in h3.grid_ring(c, k) if x in vote]
            if near:
                out[c] = sum(near) * 2 > len(near)
                break
        else:
            out[c] = facts[c] > 0
    return out


def main():
    names = [n for n in zipfile.ZipFile(ARCHIVE).namelist() if n.endswith("-street.csv")]
    # La police des transports ne publie qu'une partie des mois, et couvre aussi des régions sans autre donnée.
    names = [n for n in names if not n.endswith("-btp-street.csv")]
    with Pool() as pool:
        files = pool.map(read, names, chunksize=8)

    # Mois incomplets d'une police (jusqu'à 95 % de faits en moins) : ses faits sont ramenés à 36 mois pleins.
    months = defaultdict(list)
    for force, _month, rows, *_ in files:
        months[force].append(rows)
    scale = {}
    for force, rows in months.items():
        full = statistics.median(rows)
        scale[force] = 12 * YEARS / sum(1 if n > 0.7 * full else n / full for n in rows)
        if scale[force] > 1.02:
            print(f"{force} : mois incomplets, faits × {scale[force]:.2f}")

    per_area, lsoas, every = defaultdict(lambda: [0.0] * 3), defaultdict(set), Counter()
    facts, votes = defaultdict(lambda: [0.0] * 3), defaultdict(Counter)
    for force, _month, _rows, cells, codes, count in files:
        every.update(count)
        for area, code in codes:
            lsoas[area].add(code)
        for c, by_area in cells.items():
            for area, f in by_area.items():
                votes[c][area] += sum(f)
                if area in MANCHESTER:
                    continue
                for k in range(3):
                    facts[c][k] += f[k] * scale[force]
                    per_area[area][k] += f[k] * scale[force]
    person_years = {a: YEARS * (NORTHERN_IRELAND_PEOPLE if a == NORTHERN_IRELAND else PEOPLE_PER_LSOA * len(lsoas[a])) for a in per_area}
    index = commun.area_index(per_area, person_years)
    areas = {a: (a, index[a]) for a in per_area}
    for a in ("Westminster", "Camden", "City of London", "Birmingham", "Leeds", "Cardiff", NORTHERN_IRELAND, "Cornwall", "Surrey Heath"):
        print(f"  {a} : {len(lsoas[a])} LSOA, indice {index.get(a)}")

    activity = commun.read_places(PLACES)
    covered = coverage(every, activity)
    area_of = {}
    for c in set(activity) | set(facts):
        if not covered[h3.cell_to_parent(c, 7)]:
            area_of[c] = None
            continue
        for k in range(0, 40):
            near = Counter()
            for x in h3.grid_ring(c, k) if k else [c]:
                near.update(votes.get(x, {}))
            if near:
                break
        best = near.most_common(1)[0][0] if near else None
        area_of[c] = best if best in areas else None
    facts = {c: f for c, f in facts.items() if area_of[c]}

    commun.write(
        "GB",
        {
            "name": "Royaume-Uni",
            "measured": True,
            "gaps": "Écosse et Grand Manchester : la police n'y publie pas ces chiffres.",
            "sources": [
                {"label": "data.police.uk, faits enregistrés de novembre 2023 à octobre 2026 (Open Government Licence v3.0)", "url": "https://data.police.uk/"},
                {"label": "Overture Maps, commerces et bars (décembre 2026)", "url": "https://docs.overturemaps.org/attribution"},
            ],
        },
        activity,
        facts,
        area_of,
        areas,
        {a: "Londres" for a in LONDON},
    )


if __name__ == "__main__":
    main()
