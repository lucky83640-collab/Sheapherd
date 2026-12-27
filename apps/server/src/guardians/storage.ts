import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

export type Kind = "personne" | "gardien" | "alerte" | "jeton";

export interface StoredRecord {
  kind: Kind;
  id: string;
  value: unknown;
}

export interface Storage {
  load(): StoredRecord[];
  /** Reçoit l'état complet et n'écrit que les différences. Tout est écrit, ou rien. */
  save(records: StoredRecord[]): void;
  close(): void;
}

/**
 * Enregistrement durable de l'entraide dans un fichier SQLite.
 * Chaque ligne est chiffrée (AES-256-GCM) : une copie du fichier seul ne révèle ni nom, ni position.
 * La clé vit hors du fichier. La perdre rend les données illisibles.
 */
export class SqliteStorage implements Storage {
  private readonly db: DatabaseSync;
  private readonly key: Buffer;
  /** Dernier contenu écrit, pour n'écrire que ce qui change. */
  private saved = new Map<string, string>();

  constructor(file: string, keyHex: string) {
    if (!/^[0-9a-f]{64}$/i.test(keyHex)) {
      throw new Error("SHEAPHERD_DATA_KEY doit contenir 64 caractères hexadécimaux (openssl rand -hex 32)");
    }
    this.key = Buffer.from(keyHex, "hex");
    // getBuiltinModule : les outils de test ne connaissent pas encore « node:sqlite » dans un import.
    const sqlite = process.getBuiltinModule("node:sqlite");
    this.db = new sqlite.DatabaseSync(file);
    if (file !== ":memory:") chmodSync(file, 0o600);
    // secure_delete : ce qui est effacé (positions, messages) est vraiment remplacé par des zéros.
    this.db.exec("PRAGMA secure_delete = ON; PRAGMA synchronous = FULL; CREATE TABLE IF NOT EXISTS entraide (cle TEXT PRIMARY KEY, contenu BLOB NOT NULL)");
  }

  load(): StoredRecord[] {
    const rows = this.db.prepare("SELECT cle, contenu FROM entraide ORDER BY rowid").all() as { cle: string; contenu: Uint8Array }[];
    this.saved.clear();
    return rows.map(({ cle, contenu }) => {
      const text = this.decrypt(cle, Buffer.from(contenu));
      this.saved.set(cle, text);
      const cut = cle.indexOf(":");
      return { kind: cle.slice(0, cut) as Kind, id: cle.slice(cut + 1), value: JSON.parse(text) };
    });
  }

  save(records: StoredRecord[]) {
    const next = new Map(records.map((r) => [`${r.kind}:${r.id}`, JSON.stringify(r.value)]));
    const changed = [...next].filter(([key, text]) => this.saved.get(key) !== text);
    const removed = [...this.saved.keys()].filter((key) => !next.has(key));
    if (changed.length === 0 && removed.length === 0) return;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const write = this.db.prepare("INSERT INTO entraide (cle, contenu) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET contenu = excluded.contenu");
      const remove = this.db.prepare("DELETE FROM entraide WHERE cle = ?");
      for (const [key, text] of changed) write.run(key, this.encrypt(key, text));
      for (const key of removed) remove.run(key);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    this.saved = next;
  }

  close() {
    this.db.close();
  }

  private encrypt(id: string, text: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv).setAAD(Buffer.from(id));
    const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }

  private decrypt(id: string, data: Buffer) {
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.key, data.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(id));
      decipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
    } catch {
      throw new Error("Données de l'entraide illisibles : SHEAPHERD_DATA_KEY n'est pas la clé qui les a écrites, ou le fichier est abîmé");
    }
  }
}
