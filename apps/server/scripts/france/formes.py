#!/usr/bin/env python3
"""
Prépare les contours des vues larges (départements, intercommunalités, communes) dans data/france/formes.json.gz.

Usage : python3 formes.py <dossier contenant contours.gpkg>   (voir construire.py)

Les contours sont simplifiés arc par arc : deux voisins partagent exactement la même frontière simplifiée,
il n'y a donc ni trou ni chevauchement entre eux. Lancer ensuite apercu.ts, qui calcule les niveaux.
"""
import gzip
import json
import math
import sqlite3
import sys
from collections import Counter
from pathlib import Path

from construire import OUT, delta, parse_gpkg

# Écart maximal au vrai contour, en degrés : invisible à l'échelle où chaque découpage est affiché.
TOLERANCE = {"departement": 0.012, "intercommunalite": 0.006, "commune": 0.001}


def simplify(points, tol):
    """Douglas-Peucker itératif, longitudes corrigées de la latitude."""
    k = math.cos(math.radians(points[0][0] / 1e4))
    pts = [(a / 1e4, b / 1e4 * k) for a, b in points]
    keep = {0, len(pts) - 1}
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        (ax, ay), (bx, by) = pts[i], pts[j]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        best, at = tol, None
        for m in range(i + 1, j):
            px, py = pts[m][0] - ax, pts[m][1] - ay
            d = abs(px * dy - py * dx) / norm if norm else math.hypot(px, py)
            if d > best:
                best, at = d, m
        if at:
            keep.add(at)
            stack += [(i, at), (at, j)]
    return [points[i] for i in sorted(keep)]


def simplify_layer(shapes, tol):
    """shapes : liste de polygones (listes d'anneaux). Renvoie les mêmes, simplifiés sans casser les frontières."""
    neighbours = {}
    for polys in shapes:
        for rings in polys:
            for ring in rings:
                body = ring[:-1]
                for i, p in enumerate(body):
                    neighbours.setdefault(p, set()).update((body[i - 1], body[(i + 1) % len(body)]))
    # Un point où se rejoignent plus de deux frontières est fixe.
    fixed = {p for p, n in neighbours.items() if len(n) > 2}
    cache = {}

    def arc(points):
        flip = points[0] > points[-1] or (points[0] == points[-1] and points[1] > points[-2])
        key = tuple(reversed(points)) if flip else tuple(points)
        if key not in cache:
            if key[0] == key[-1]:
                # Anneau isolé : on le coupe au point le plus éloigné.
                far = max(range(len(key)), key=lambda i: math.dist(key[0], key[i]))
                cache[key] = simplify(key[: far + 1], tol)[:-1] + simplify(key[far:], tol) if 0 < far < len(key) - 1 else list(key)
            else:
                cache[key] = simplify(key, tol)
        return cache[key][::-1] if flip else cache[key]

    out = []
    for polys in shapes:
        done = []
        for rings in polys:
            new_rings = []
            for ring in rings:
                body = ring[:-1]
                cuts = [i for i, p in enumerate(body) if p in fixed]
                # Sans point fixe, on part d'un point qui ne dépend pas du sens ni du début de l'anneau.
                start = cuts[0] if cuts else body.index(min(body))
                turned = body[start:] + body[:start] + [body[start]]
                result, piece = [], [turned[0]]
                for p in turned[1:]:
                    piece.append(p)
                    if p in fixed or p is turned[-1]:
                        result += arc(piece)[:-1]
                        piece = [p]
                if len(piece) > 1:
                    result += arc(piece)[:-1]
                if len(result) >= 3:
                    new_rings.append(result + [result[0]])
                elif not new_rings:
                    break
            if new_rings:
                done.append(new_rings)
        out.append(done)
    return out


def ring_area(r):
    k = math.cos(math.radians(r[0][0] / 1e4))
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:]))) * k / 2e8


def main():
    db = sqlite3.connect(Path(sys.argv[1]) / "contours.gpkg")
    layers = {
        "departement": db.execute("select insee_dep, nom, geom from departement order by 1").fetchall(),
        "intercommunalite": db.execute(
            "select siren_epci, nom_officiel, geom, codes_insee_des_communes_membres from epci order by 1"
        ).fetchall(),
        "commune": db.execute("select insee_com, nom, geom from commune order by 1").fetchall(),
    }
    out = {}
    for kind, rows in layers.items():
        tol = TOLERANCE[kind]
        shapes = simplify_layer([parse_gpkg(r[2]) for r in rows], tol)
        items = []
        for row, polys in zip(rows, shapes):
            polys.sort(key=lambda p: -ring_area(p[0]))
            # Les îlots minuscules à cette échelle ne servent à rien ; le plus grand morceau reste toujours.
            polys = [p[0] for i, p in enumerate(polys) if i == 0 or ring_area(p[0]) > (4 * tol) ** 2]
            item = [row[0], row[1], [delta(r) for r in polys]]
            if kind == "intercommunalite":
                item.append((row[3] or "").split("/"))
            items.append(item)
        out[kind] = items
        n = sum(len(r) // 2 for i in items for r in i[2])
        print(kind, len(items), "formes,", round(n / len(items), 1), "points en moyenne, vides :", Counter(not i[2] for i in items)[True])
    raw = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode()
    (OUT / "formes.json.gz").write_bytes(gzip.compress(raw, 9, mtime=0))
    print(len((OUT / "formes.json.gz").read_bytes()) // 1000, "ko")


if __name__ == "__main__":
    main()
