#!/usr/bin/env python3
"""
Télécharge les lieux d'un pays (commerces, bars, gares…) publiés par Overture Maps.

Usage : python3 lieux.py <dossier> <pays> <sud> <ouest> <nord> <est> [<sud> <ouest> <nord> <est>…]
Exemple : python3 lieux.py /tmp/pays GB 49.8 -8.7 60.9 1.8
Dépendances : pip install pyarrow

Thème « places » seulement : licences CDLA-Permissive 2.0, Apache 2.0 et CC0. Les autres thèmes d'Overture
(limites administratives, rues) viennent d'OpenStreetMap (ODbL) : ne pas les mêler aux scores.
Aucun nom de lieu n'est gardé.
"""
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import reduce
from operator import or_
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

RELEASE = "2026-12-16.0"
out, country = Path(sys.argv[1]), sys.argv[2]
numbers = list(map(float, sys.argv[3:]))
boxes = [numbers[i : i + 4] for i in range(0, len(numbers), 4)]

s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("HTTPS_PROXY") or None)
places = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/", filesystem=s3, format="parquet")
within = lambda south, west, north, east: (
    (ds.field("bbox", "xmin") >= west) & (ds.field("bbox", "xmax") <= east)
    & (ds.field("bbox", "ymin") >= south) & (ds.field("bbox", "ymax") <= north)
)
inside = reduce(or_, (within(*box) for box in boxes))
columns = {
    "lat": ds.field("bbox", "ymin"),
    "lng": ds.field("bbox", "xmin"),
    "category": ds.field("basic_category"),
    "status": ds.field("operating_status"),
    "addresses": ds.field("addresses"),
}


def read(fragment):
    t = ds.FileSystemDataset([fragment], places.schema, places.format, s3).to_table(filter=inside, columns=columns)
    if not len(t):
        return None
    has_address = pc.greater(pc.list_value_length(t["addresses"]), 0)
    first = pc.list_element(pc.if_else(has_address, t["addresses"], None), 0)
    t = t.drop(["addresses"]).append_column("country", pc.struct_field(first, "country"))
    return t.filter(pc.and_kleene(pc.equal(t["country"], country), pc.not_equal(pc.fill_null(t["status"], ""), "permanently_closed")))


with ThreadPoolExecutor(8) as pool:
    tables = [t.combine_chunks() for t in pool.map(read, places.get_fragments()) if t is not None]
table = pa.concat_tables(tables).select(["lat", "lng", "category"])
pq.write_table(table, out / f"lieux-{country}.parquet")
print(len(table), "lieux")
