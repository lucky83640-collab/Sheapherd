import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

/** Une tuile du réseau de rues (0,05° × 0,05°), telle qu'écrite par scripts/import-rues.mjs. */
export interface StreetTile {
  key: string;
  nodeCount: number;
  edgeCount: number;
  /** Coordonnées des sommets en 1e-5 degré [lat, lng…]. */
  nodes: Int32Array;
  /** Sommets partagés avec d'autres tuiles : [numéro local, numéro national…]. */
  shared: Int32Array;
  edgeFrom: Int32Array;
  edgeTo: Int32Array;
  edgeClass: Uint8Array;
  /** Bits 0-1 : éclairage ; puis EDGE_FAST_ROAD, EDGE_CLOSED_AT_NIGHT, EDGE_IN_PARK ; bits 5-7 : densité de lampadaires. */
  edgeFlags: Uint8Array;
  edgeName: Int32Array;
  edgeLength: Float32Array;
  /** Numéro de la cellule H3 du milieu du tronçon, dans `cells`. */
  edgeCell: Uint16Array;
  geomCoords: Int32Array;
  geomOffset: Int32Array;
  cameras: Map<number, number[]>;
  names: string[];
  cells: string[];
  /** Lampadaires de la tuile, du sud au nord, en 1e-5 degré [lat, lng…]. Vide avec d'anciens fichiers. */
  lampPoints: Int32Array;
  /** Position des caméras proches des rues de la tuile, par numéro, en 1e-5 degré. */
  cameraPoints: Map<number, [number, number]>;
}

export interface StreetIndex {
  version: number;
  attribution: string;
  osmDate: string;
  /** Territoire couvert, affiché tel quel (« la France »). */
  zone: string;
  classes: string[];
  tileDegrees: number;
  /** Par tuile « lat_lng » : [position, taille, nombre de tronçons]. */
  tiles: Record<string, [number, number, number]>;
}

/** Lecture d'entiers à longueur variable. */
class Reader {
  private i = 0;
  constructor(private b: Buffer) {}
  u(): number {
    let x = 0;
    let m = 1;
    for (;;) {
      const c = this.b[this.i++];
      x += (c & 127) * m;
      if (c < 128) return x;
      m *= 128;
    }
  }
  s(): number {
    const x = this.u();
    return x % 2 ? -(x + 1) / 2 : x / 2;
  }
}

function decode(key: string, raw: Buffer): StreetTile {
  // En tête : la taille des 10 colonnes puis du texte (noms et cellules).
  const sizes = Array.from({ length: 11 }, (_, i) => raw.readUInt32LE(4 * i));
  let at = 44;
  const [head, nodesR, sharedR, ends, kind, name, len, cell, geom, cams] = sizes.slice(0, 10).map((n) => {
    const r = new Reader(raw.subarray(at, at + n));
    at += n;
    return r;
  });
  const [names, cells, lamps = [], cameraList = []] = JSON.parse(raw.toString("utf8", at)) as [
    string[], string[], number[]?, [number, number, number][]?,
  ];
  const lampPoints = Int32Array.from(lamps);
  for (let i = 2; i < lampPoints.length; i++) lampPoints[i] += lampPoints[i - 2];
  const nodeCount = head.u();
  const m = head.u();
  const sharedCount = head.u();

  const nodes = new Int32Array(nodeCount * 2);
  for (let i = 0, lat = 0, lng = 0; i < nodeCount; i++) {
    nodes[2 * i] = lat += nodesR.s();
    nodes[2 * i + 1] = lng += nodesR.s();
  }
  const shared = new Int32Array(sharedCount * 2);
  for (let i = 0, local = 0; i < sharedCount; i++) {
    shared[2 * i] = local += sharedR.u();
    shared[2 * i + 1] = sharedR.u();
  }
  const t: StreetTile = {
    key, nodeCount, edgeCount: m, nodes, shared, names, cells, lampPoints,
    cameraPoints: new Map(cameraList.map(([id, lat, lng]) => [id, [lat, lng]])),
    edgeFrom: new Int32Array(m),
    edgeTo: new Int32Array(m),
    edgeClass: new Uint8Array(m),
    edgeFlags: new Uint8Array(m),
    edgeName: new Int32Array(m),
    edgeLength: new Float32Array(m),
    edgeCell: new Uint16Array(m),
    geomCoords: new Int32Array(0),
    geomOffset: new Int32Array(m + 1),
    cameras: new Map(),
  };
  const coords: number[] = [];
  for (let e = 0, prev = 0, c = 0; e < m; e++) {
    const a = prev + ends.s();
    const b = (prev = a + ends.s());
    t.edgeFrom[e] = a;
    t.edgeTo[e] = b;
    t.edgeClass[e] = kind.u();
    t.edgeFlags[e] = kind.u();
    t.edgeName[e] = name.u() - 1;
    t.edgeLength[e] = len.u() / 10;
    t.edgeCell[e] = c += cell.s();
    let lat = nodes[2 * a];
    let lng = nodes[2 * a + 1];
    for (let k = geom.u(); k > 0; k--) coords.push((lat += geom.s()), (lng += geom.s()));
    t.geomOffset[e + 1] = coords.length;
    const n = cams.u();
    if (n > 0) t.cameras.set(e, Array.from({ length: n }, () => cams.u()));
  }
  t.geomCoords = Int32Array.from(coords);
  return t;
}

/** Fichiers rues.json et rues.bin d'un dossier : lit une tuile à la fois. */
export class TileFile {
  readonly index: StreetIndex;
  private readonly bin: string;

  static open(dir: string): TileFile | null {
    return existsSync(join(dir, "rues.json")) && existsSync(join(dir, "rues.bin")) ? new TileFile(dir) : null;
  }

  private constructor(dir: string) {
    this.index = JSON.parse(readFileSync(join(dir, "rues.json"), "utf8")) as StreetIndex;
    if (this.index.version !== 1) throw new Error(`${dir}/rues.json : version ${this.index.version} inconnue`);
    this.bin = join(dir, "rues.bin");
  }

  has(key: string) {
    return this.index.tiles[key] !== undefined;
  }

  read(key: string): StreetTile {
    const [offset, size] = this.index.tiles[key];
    const buffer = Buffer.allocUnsafe(size);
    const fd = openSync(this.bin, "r");
    try {
      if (readSync(fd, buffer, 0, size, offset) !== size) throw new Error(`${this.bin} : tuile ${key} tronquée`);
    } finally {
      closeSync(fd);
    }
    return decode(key, brotliDecompressSync(buffer));
  }
}
