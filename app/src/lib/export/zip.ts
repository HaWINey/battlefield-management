import { open, type FileHandle } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";

/**
 * Écriture d'une archive ZIP sur disque, entrée par entrée (module 13 R17, export d'une entreprise), sans dépendance :
 * - tampons en mémoire (JSON, CSV) : compressés (deflate) ;
 * - fichiers du stockage : copiés tels quels (méthode « store » : photos et PDF sont déjà compressés), lus en flux
 *   (deux passes : CRC puis copie), jamais chargés en entier ;
 * - ZIP64 automatique au-delà de 4 Gio (taille d'une entrée, position, ou plus de 65 535 entrées) ;
 * - noms en UTF-8 (bit 11).
 */

const MAX32 = 0xffffffff;

interface Entree {
  nom: Buffer;
  crc: number;
  tailleCompressee: number;
  taille: number;
  position: number;
  methode: 0 | 8;
  heure: number;
  date: number;
}

function dateDos(d: Date): { heure: number; date: number } {
  const annee = Math.max(1980, d.getFullYear());
  return {
    heure: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((annee - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Nom d'entrée sûr : barres obliques, ni « .. », ni chemin absolu, ni octet nul. */
export function nomEntreeSur(nom: string): string {
  const propre = nom
    .replace(/\\/g, "/")
    .split("/")
    .filter((s) => s && s !== "." && s !== "..")
    .map((s) => s.replace(/\0/g, ""))
    .join("/");
  if (!propre) throw new Error("Nom d'entrée ZIP vide");
  return propre;
}

export class EcrivainZip {
  private entrees: Entree[] = [];
  private position = 0;
  private noms = new Set<string>();

  private constructor(private readonly fh: FileHandle, private readonly maintenant: Date) {}

  static async ouvrir(chemin: string, maintenant = new Date()): Promise<EcrivainZip> {
    return new EcrivainZip(await open(chemin, "w"), maintenant);
  }

  private async ecrire(b: Buffer): Promise<void> {
    let fait = 0;
    while (fait < b.length) {
      const { bytesWritten } = await this.fh.write(b, fait, b.length - fait, this.position + fait);
      fait += bytesWritten;
    }
    this.position += b.length;
  }

  private nomUnique(nom: string): Buffer {
    let n = nomEntreeSur(nom);
    if (this.noms.has(n)) {
      const i = n.lastIndexOf(".");
      let k = 2;
      while (this.noms.has(i > 0 ? `${n.slice(0, i)}-${k}${n.slice(i)}` : `${n}-${k}`)) k++;
      n = i > 0 ? `${n.slice(0, i)}-${k}${n.slice(i)}` : `${n}-${k}`;
    }
    this.noms.add(n);
    return Buffer.from(n, "utf8");
  }

  private enTeteLocal(e: Entree): Buffer {
    const zip64 = e.taille >= MAX32 || e.tailleCompressee >= MAX32;
    const extra = zip64 ? Buffer.alloc(20) : Buffer.alloc(0);
    if (zip64) {
      extra.writeUInt16LE(0x0001, 0);
      extra.writeUInt16LE(16, 2);
      extra.writeBigUInt64LE(BigInt(e.taille), 4);
      extra.writeBigUInt64LE(BigInt(e.tailleCompressee), 12);
    }
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(zip64 ? 45 : 20, 4);
    h.writeUInt16LE(0x0800, 6);
    h.writeUInt16LE(e.methode, 8);
    h.writeUInt16LE(e.heure, 10);
    h.writeUInt16LE(e.date, 12);
    h.writeUInt32LE(e.crc >>> 0, 14);
    h.writeUInt32LE(zip64 ? MAX32 : e.tailleCompressee, 18);
    h.writeUInt32LE(zip64 ? MAX32 : e.taille, 22);
    h.writeUInt16LE(e.nom.length, 26);
    h.writeUInt16LE(extra.length, 28);
    return Buffer.concat([h, e.nom, extra]);
  }

  /** Entrée depuis un tampon (compressée). */
  async ajouterTampon(nom: string, contenu: Buffer | string): Promise<void> {
    const donnees = typeof contenu === "string" ? Buffer.from(contenu, "utf8") : contenu;
    const compresse = deflateRawSync(donnees);
    const { heure, date } = dateDos(this.maintenant);
    const e: Entree = { nom: this.nomUnique(nom), crc: crc32(donnees), tailleCompressee: compresse.length, taille: donnees.length, position: this.position, methode: 8, heure, date };
    await this.ecrire(this.enTeteLocal(e));
    await this.ecrire(compresse);
    this.entrees.push(e);
  }

  /** Entrée depuis un fichier local (copié tel quel, lu en flux). */
  async ajouterFichier(nom: string, chemin: string, modifieLe?: Date): Promise<void> {
    let crc = 0;
    let taille = 0;
    for await (const morceau of createReadStream(chemin)) {
      crc = crc32(morceau as Buffer, crc);
      taille += (morceau as Buffer).length;
    }
    const { heure, date } = dateDos(modifieLe ?? this.maintenant);
    const e: Entree = { nom: this.nomUnique(nom), crc, tailleCompressee: taille, taille, position: this.position, methode: 0, heure, date };
    await this.ecrire(this.enTeteLocal(e));
    let copie = 0;
    for await (const morceau of createReadStream(chemin)) {
      await this.ecrire(morceau as Buffer);
      copie += (morceau as Buffer).length;
    }
    if (copie !== taille) throw new Error(`Fichier modifié pendant l'export : ${nom}`);
    this.entrees.push(e);
  }

  /** Répertoire central et fin d'archive ; ferme le fichier. Retourne la taille de l'archive. */
  async fermer(): Promise<number> {
    try {
      const debutCentral = this.position;
      for (const e of this.entrees) {
        const tailles64 = e.taille >= MAX32 || e.tailleCompressee >= MAX32;
        const position64 = e.position >= MAX32;
        const champs: bigint[] = [];
        if (tailles64) champs.push(BigInt(e.taille), BigInt(e.tailleCompressee));
        if (position64) champs.push(BigInt(e.position));
        const extra = champs.length ? Buffer.alloc(4 + champs.length * 8) : Buffer.alloc(0);
        if (champs.length) {
          extra.writeUInt16LE(0x0001, 0);
          extra.writeUInt16LE(champs.length * 8, 2);
          champs.forEach((v, i) => extra.writeBigUInt64LE(v, 4 + i * 8));
        }
        const h = Buffer.alloc(46);
        h.writeUInt32LE(0x02014b50, 0);
        h.writeUInt16LE(45, 4);
        h.writeUInt16LE(champs.length ? 45 : 20, 6);
        h.writeUInt16LE(0x0800, 8);
        h.writeUInt16LE(e.methode, 10);
        h.writeUInt16LE(e.heure, 12);
        h.writeUInt16LE(e.date, 14);
        h.writeUInt32LE(e.crc >>> 0, 16);
        h.writeUInt32LE(tailles64 ? MAX32 : e.tailleCompressee, 20);
        h.writeUInt32LE(tailles64 ? MAX32 : e.taille, 24);
        h.writeUInt16LE(e.nom.length, 28);
        h.writeUInt16LE(extra.length, 30);
        h.writeUInt32LE(position64 ? MAX32 : e.position, 42);
        await this.ecrire(Buffer.concat([h, e.nom, extra]));
      }
      const tailleCentral = this.position - debutCentral;
      const n = this.entrees.length;
      const zip64 = n >= 0xffff || debutCentral >= MAX32 || tailleCentral >= MAX32;
      if (zip64) {
        const debutFin64 = this.position;
        const r = Buffer.alloc(56);
        r.writeUInt32LE(0x06064b50, 0);
        r.writeBigUInt64LE(44n, 4);
        r.writeUInt16LE(45, 12);
        r.writeUInt16LE(45, 14);
        r.writeBigUInt64LE(BigInt(n), 24);
        r.writeBigUInt64LE(BigInt(n), 32);
        r.writeBigUInt64LE(BigInt(tailleCentral), 40);
        r.writeBigUInt64LE(BigInt(debutCentral), 48);
        const loc = Buffer.alloc(20);
        loc.writeUInt32LE(0x07064b50, 0);
        loc.writeBigUInt64LE(BigInt(debutFin64), 8);
        loc.writeUInt32LE(1, 16);
        await this.ecrire(Buffer.concat([r, loc]));
      }
      const f = Buffer.alloc(22);
      f.writeUInt32LE(0x06054b50, 0);
      f.writeUInt16LE(zip64 ? 0xffff : n, 8);
      f.writeUInt16LE(zip64 ? 0xffff : n, 10);
      f.writeUInt32LE(zip64 ? MAX32 : tailleCentral, 12);
      f.writeUInt32LE(zip64 ? MAX32 : debutCentral, 16);
      await this.ecrire(f);
      return this.position;
    } finally {
      await this.fh.close();
    }
  }
}
