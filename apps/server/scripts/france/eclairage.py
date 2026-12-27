#!/usr/bin/env python3
"""Rassemble les inventaires publics de lampadaires pour import-rues.mjs (option --lampadaires).

Usage : python3 -I eclairage.py <dossier des fichiers téléchargés> <lampadaires.csv>

Fichiers attendus (data.gouv.fr et DataSud, Licence Ouverte) :
  marseille.csv  Marseille - Eclairage 2023
  antibes.csv    Éclairage public à Antibes Juan-les-Pins
  syane.csv      Points lumineux dont le Syane est exploitant (Haute-Savoie)
  sigerly.zip    Points lumineux du SIGERLy (métropole de Lyon hors Lyon)
  sde18.json     Supports Eclairage Public du SDE18 (Cher)

Sortie : « lat;lng;complet » en degrés. complet = 1 si l'inventaire couvre toute la ville : là seulement, une rue sans
lampadaire est dite non éclairée. Les points éteints la nuit, hors service ou décoratifs sont écartés.
"""
import csv, io, json, math, re, struct, sys, zipfile

E = 0.0818191910428158  # ellipsoïde GRS80


def lambert(lat0, lat1, lat2, x0, y0):
    """Inverse d'une projection conique conforme (Lambert 93 et zones CC), méridien central 3° E."""
    r = math.radians
    m = lambda p: math.cos(p) / math.sqrt(1 - (E * math.sin(p)) ** 2)
    t = lambda p: math.tan(math.pi / 4 - p / 2) / ((1 - E * math.sin(p)) / (1 + E * math.sin(p))) ** (E / 2)
    p1, p2 = r(lat1), r(lat2)
    n = math.log(m(p1) / m(p2)) / math.log(t(p1) / t(p2))
    f = 6378137 * m(p1) / (n * t(p1) ** n)
    rho0 = f * t(r(lat0)) ** n

    def inverse(x, y):
        dx, dy = x - x0, rho0 - (y - y0)
        k = (math.hypot(dx, dy) / f) ** (1 / n)
        p = math.pi / 2 - 2 * math.atan(k)
        for _ in range(6):
            s = E * math.sin(p)
            p = math.pi / 2 - 2 * math.atan(k * ((1 - s) / (1 + s)) ** (E / 2))
        return math.degrees(p), 3 + math.degrees(math.atan2(dx, dy) / n)

    return inverse


L93 = lambert(46.5, 49, 44, 700000, 6600000)
CC44 = lambert(44, 43.25, 44.75, 1700000, 3200000)


def text(path):
    raw = open(path, "rb").read()
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("cp1252", "replace")


def marseille(path):
    for r in csv.DictReader(io.StringIO(text(path))):
        if r["DOMAINE"].strip().lower().split("/")[-1].strip() in ("eclairage public", "ep") and r["LATITUDE"]:
            yield float(r["LATITUDE"]), float(r["LONGITUDE"])


def antibes(path):
    for line in text(path).splitlines()[1:]:
        m = re.search(r"(20\d{5}\.\d+?)(31\d{5}\.\d+)", line.replace(" ", ""))
        if m:
            yield CC44(float(m[1]), float(m[2]))


def cnig(path):
    """Standard CNIG « éclairage extérieur », en Lambert 93."""
    s = text(path)
    for r in csv.DictReader(io.StringIO(s), delimiter="\t" if "\t" in s[:200] else ","):
        if r["statut"] == "En service" and r["eclairagePublic"] == "OUI" and r["extinctionNuit"] != "OUI" and r["X"]:
            yield L93(float(r["X"].replace(",", ".")), float(r["Y"].replace(",", ".")))


def sigerly(path):
    """Fichier de formes en Web Mercator."""
    z = zipfile.ZipFile(path)
    name = next(n for n in z.namelist() if n.endswith(".shp"))
    shp = z.read(name)
    at = 100
    while at < len(shp):
        words = struct.unpack(">i", shp[at + 4 : at + 8])[0]
        if struct.unpack("<i", shp[at + 8 : at + 12])[0] == 1:  # 0 : ligne sans position
            x, y = struct.unpack("<2d", shp[at + 12 : at + 28])
            yield math.degrees(2 * math.atan(math.exp(y / 6378137)) - math.pi / 2), math.degrees(x / 6378137)
        at += 8 + 2 * words


def geojson(path):
    for f in json.loads(text(path))["features"]:
        if f["geometry"]:
            lng, lat = f["geometry"]["coordinates"][:2]
            yield lat, lng


# Fichier, lecteur, inventaire complet, zone attendue (sud, ouest, nord, est) : un point en dehors est une erreur de saisie.
LAMPS = [
    ("marseille.csv", marseille, 1, (43.16, 5.22, 43.40, 5.55)),
    ("antibes.csv", antibes, 0, (43.52, 7.05, 43.63, 7.16)),
    ("syane.csv", cnig, 0, (45.6, 5.7, 46.5, 7.1)),
    ("sigerly.zip", sigerly, 0, (45.4, 4.5, 46.1, 5.3)),
    ("sde18.json", geojson, 0, (46.4, 1.7, 47.7, 3.1)),
]

source, out = sys.argv[1:3]
points = {}
for name, reader, complete, (s, w, n, e) in LAMPS:
    kept = outside = 0
    for lat, lng in reader(f"{source}/{name}"):
        if s <= lat <= n and w <= lng <= e:
            points[(round(lat, 5), round(lng, 5))] = complete
            kept += 1
        else:
            outside += 1
    print(f"{name} : {kept} points, {outside} hors zone")
with open(out, "w") as f:
    f.writelines(f"{lat:.5f};{lng:.5f};{c}\n" for (lat, lng), c in points.items())
print(f"{out} : {len(points)} points distincts")
