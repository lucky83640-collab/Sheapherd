"""
Écrit les données de vigilance d'un pays dans apps/server/data/pays/<code>/. Commun à tous les pays hors France.

Principe (docs/VIGILANCE-MONDE.md) : chaque zone est comparée à la moyenne de SON pays, jamais à un autre pays.
  valeur de jour d'une cellule = effet du district × effet du lieu / effet moyen du district

Entrées, par cellule H3 de résolution 9 :
  activity[cell] = [lieux, commerces, bars]
  facts[cell]    = faits enregistrés par indicateur (pays qui publient des positions), sinon {}
  area_of[cell]  = code du district, ou None si aucun chiffre n'est publié là
  areas[code]    = (nom, indice) ; indice 1 = moyenne nationale par habitant, None = pas assez de chiffres
"""
import gzip
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import h3

DATA = Path(__file__).resolve().parents[2] / "data" / "pays"
RES = 9
TILE_RES = 3
# Vues larges, de la plus fine à la plus large.
WIDE = (6, 5, 4, 3)
SMOOTHING = 5
# Lissage du lieu, en part de l'intensité moyenne : peu de faits, donc proche de la moyenne du district.
LOCAL_SMOOTHING = 0.1
MIN_HOT_SHARE = 5
MIN_HOT_WEIGHT = 200

SHOPS = {
    "restaurant", "casual_eatery", "fast_food_restaurant", "cafe", "coffee_shop", "bar", "hotel", "bed_and_breakfast",
    "shopping_mall", "department_store", "convenience_store", "food_and_beverage_store", "fashion_and_apparel_store",
    "electronics_store", "flowers_and_gifts_store", "books_music_and_video_store", "sporting_goods_store",
    "personal_care_and_beauty_store", "pharmacy_and_drug_store", "discount_store", "specialty_store",
    "second_hand_store", "arts_crafts_and_hobby_store", "warehouse_club_store", "dance_club",
}
BARS = {"bar", "dance_club"}

clamp = lambda x, lo, hi: min(hi, max(lo, x))


def read_places(path):
    """Lieux Overture (lieux.py) -> activity."""
    import pyarrow.parquet as pq

    t = pq.read_table(path).to_pydict()
    out = defaultdict(lambda: [0, 0, 0])
    for lat, lng, category in zip(t["lat"], t["lng"], t["category"]):
        a = out[h3.latlng_to_cell(lat, lng, RES)]
        a[0] += 1
        a[1] += category in SHOPS
        a[2] += category in BARS
    return dict(out)


def area_index(facts, person_years, national=None):
    """
    Même indice qu'en France : moyenne géométrique des (faits + 5) / (attendus au taux national + 5).
    national : taux officiels par habitant et par an, si l'on n'a que quelques villes du pays.
    """
    n = len(next(iter(facts.values())))
    if national is None:
        total = sum(person_years[a] for a in facts)
        national = [sum(f[k] for f in facts.values()) / total for k in range(n)]
    print("Taux nationaux pour 1 000 hab. et par an :", [round(1000 * x, 2) for x in national])
    return {
        a: round(math.exp(sum(math.log((f[k] + SMOOTHING) / (national[k] * person_years[a] + SMOOTHING)) for k in range(n)) / n), 2)
        for a, f in facts.items()
    }


def measured_intensity(facts, cells):
    """
    Intensité tirée des positions publiées (1 = moyenne des cellules où un fait est enregistré). Elles sont arrondies au
    milieu de rue le plus proche : on lisse avec les six cellules voisines. Chaque indicateur compte autant.
    """
    n = len(next(iter(facts.values())))
    mean = [sum(f[k] for f in facts.values()) / len(facts) for k in range(n)]
    raw = {c: sum(f[k] / mean[k] for k in range(n)) / n for c, f in facts.items()}
    out = {}
    for c in cells:
        ring = sum(raw.get(x, 0) for x in h3.grid_ring(c, 1))
        out[c] = (raw.get(c, 0) + 0.25 * ring) / 2.5
    return out


def place_effect(activity):
    """Pays sans positions publiées : effet estimé d'après le type de lieu, comme en France (packages/core)."""
    return {c: 1.35 if s >= 60 else 1.2 if s >= 25 else 0.9 if s < 8 else 1.0 for c, (_n, s, _b) in activity.items()}


def keep_near(activity, facts, rings=2):
    """Ville sans contour : ne garde que les lieux à environ 600 m d'un fait enregistré (le reste est une autre commune)."""
    near = {x for c in facts for x in h3.grid_disk(c, rings)}
    return {c: a for c, a in activity.items() if c in near}


def assign(activity, polygons, codes, max_degrees=0.05):
    """
    Zone de chaque cellule : le contour le plus proche de son centre. Un lieu à plus d'environ 5 km de tout contour est
    mal placé (en mer, à l'étranger) : écarté. Renvoie (activity filtrée, area_of).
    """
    from shapely import STRtree
    from shapely.geometry import Point

    cells = list(activity)
    points = [Point(*reversed(h3.cell_to_latlng(c))) for c in cells]
    area_of = {c: codes[i] for c, p, i in zip(cells, points, STRtree(polygons).nearest(points)) if polygons[i].distance(p) < max_degrees}
    return {c: a for c, a in activity.items() if c in area_of}, area_of


def level(value):
    return -1 if value is None else 4 if value >= 2.2 else 3 if value >= 1.7 else 2 if value >= 1.3 else 1 if value >= 1 else 0


def write(code, meta, activity, facts, area_of, areas, city_of=None):
    """
    meta : name, sources, measured (True si l'effet du lieu vient de faits localisés).
    city_of : {district: ville}, pour signaler « Londres » une fois plutôt que ses 33 districts.
    """
    city_of = city_of or {}
    cells = sorted(set(activity) | set(facts))
    act = {c: activity.get(c, [0, 0, 0]) for c in cells}
    effect = measured_intensity(facts, cells) if facts else place_effect(act)
    # Le chiffre du district est déjà une moyenne, centre compris : on le répartit, sans compter le centre deux fois.
    sums = defaultdict(lambda: [0.0, 0])
    for c in cells:
        s = sums[area_of[c]]
        s[0] += effect[c] * act[c][0]
        s[1] += act[c][0]
    average = {a: s[0] / s[1] if s[1] else 1 for a, s in sums.items()}

    order = sorted(a for a in areas if a in sums)
    position = {a: i for i, a in enumerate(order)}
    tiles = defaultdict(list)
    stats = {r: defaultdict(lambda: [[0.0, 0, 0, 0], [0.0, 0, 0, 0], 0, Counter()]) for r in WIDE}
    hot = [defaultdict(lambda: [0, 0, 0, 0.0, 0.0]) for _ in range(2)]
    share = [Counter(), Counter()]
    for c in cells:
        a = area_of[c]
        n, _shops, bars = act[c]
        local = 1
        if a and facts:
            # Racine et bornes, comme pour le district : un seul point très chargé ne domine pas la carte.
            local = round(clamp(math.sqrt((effect[c] + LOCAL_SMOOTHING) / (average[a] + LOCAL_SMOOTHING)), 0.7, 1.6), 2)
        elif a:
            local = round(effect[c] / average[a], 2)
        prior = clamp(math.sqrt(areas[a][1]), 0.7, 1.6) if a and areas[a][1] is not None else None
        tiles[h3.cell_to_parent(c, TILE_RES)].append([c[2:].rstrip("f"), position[a] if a else -1, round(local * 100), n, int(bars >= 4)])
        for night in (0, 1):
            v = None if prior is None else prior * local * ((1.1 * (1.2 if bars >= 4 else 1)) if night else 1)
            lv = level(v)
            share[night][lv] += n
            for r in WIDE:
                s = stats[r][h3.cell_to_parent(c, r)]
                x = s[night]
                if v is None:
                    x[2] += n + 0.1
                else:
                    x[0] += v
                    x[1] += 1
                    x[3] += n if lv >= 3 else 0
                    if not night:
                        s[2] += n + 0.1
                        s[3][a] += n + 1
            if a and v is not None:
                h = hot[night][city_of.get(a, areas[a][0])]
                h[0] += n
                if lv >= 3:
                    la, lo = h3.cell_to_latlng(c)
                    h[1] += n
                    h[2] += n if lv == 4 else 0
                    h[3] += la * n
                    h[4] += lo * n

    wide = {}
    for r in WIDE:
        rows = []
        for c, (day, night, known, names) in sorted(stats[r].items()):
            unknown = day[2]
            ok = known >= unknown and known > 0
            lv = [level(x[0] / x[1]) if ok else -1 for x in (day, night)]
            part = [round(100 * x[3] / known) if ok else 0 for x in (day, night)]
            rows.append([c, position[names.most_common(1)[0][0]] if names else -1, *lv, *part])
        wide[r] = rows
    spots = [
        [
            [city, round(h[3] / h[1], 4), round(h[4] / h[1], 4), 4 if 100 * h[2] / h[0] >= MIN_HOT_SHARE else 3, h[1]]
            for city, h in sorted(day.items(), key=lambda kv: -kv[1][1])
            if h[1] >= MIN_HOT_WEIGHT and 100 * h[1] / h[0] >= MIN_HOT_SHARE
        ]
        for day in hot
    ]

    out = DATA / code
    out.mkdir(parents=True, exist_ok=True)
    for f in out.glob("*.gz"):
        f.unlink()
    dump = lambda name, data: (out / name).write_bytes(
        gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0)
    )
    for tile, rows in tiles.items():
        dump(f"{tile}.json.gz", rows)
    dump("apercu.json.gz", {"wide": wide, "hotSpots": {"day": spots[0], "night": spots[1]}})
    (out / "index.json").write_text(
        json.dumps({**meta, "tiles": sorted(tiles), "areas": [list(areas[a]) for a in order]}, ensure_ascii=False, separators=(",", ":")) + "\n"
    )

    known = sum(v for k, v in share[0].items() if k >= 0)
    print(f"{len(cells)} cellules, {len(order)} districts, {sum(f.stat().st_size for f in out.iterdir()) // 1000} ko")
    print(f"Sans données : {100 * share[0][-1] / (known + share[0][-1]):.1f} % de l'activité")
    for night, name in enumerate(("jour", "nuit")):
        print(f"Niveaux 0 à 4, {name} :", " · ".join(f"{100 * share[night][k] / known:.1f} %" for k in range(5)))
        print(f"  zones signalées ({name}) : {len(spots[night])} :", ", ".join(f"{s[0]} ({s[3]})" for s in spots[night][:20]))
