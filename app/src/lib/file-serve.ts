import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { prefixeDeCle, stockage } from "@/lib/storage";

/**
 * Service de fichiers robuste :
 *  - streaming (rien n'est chargé en mémoire, même un vidéo de 60 Mo) ;
 *  - support des requêtes Range (lecture vidéo qui « seek », reprises) ;
 *  - miniatures d'images à la volée (sharp), cachées sous la clé « .thumbs/… ».
 * Tout passe par lib/storage (disque local ou S3 : en S3, le flux est relayé, jamais redirigé).
 */

const THUMB_WIDTHS = [96, 320, 480, 800, 1600];

export function normalizeThumbWidth(raw: string | null): number | null {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n) || n <= 0) return null;
  return THUMB_WIDTHS.reduce((best, w) => (Math.abs(w - n) < Math.abs(best - n) ? w : best));
}

/** Clé du cache des miniatures, dans l'espace de l'organisation du fichier source (étape 7 R7 ; Exemple : « .thumbs/… »). */
export function cleMiniature(cleSource: string, idCache: string, width: number): string {
  return `${prefixeDeCle(cleSource)}.thumbs/${idCache}-w${width}.webp`;
}

/** Clé de la miniature webp d'un fichier stocké (générée et cachée au premier accès). */
/**
 * Réencode une image en webp réduit. sharp ne recopie AUCUNE métadonnée sans withMetadata() : ni EXIF, ni GPS, ni
 * appareil (garde-fou des pages publiques, ex. photos montrées aux sous-traitants — test bloquant file-serve.test.ts).
 */
export async function reencoderSansMetadonnees(source: string | Buffer, width: number): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(source)
    .rotate() // respecte l'orientation EXIF des photos de téléphone (puis l'EXIF est retiré)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
}

export async function miniature(cleSource: string, idCache: string, width: number): Promise<string> {
  const st = stockage();
  const cle = cleMiniature(cleSource, idCache, width);
  if (await st.exists(cle)) return cle;
  const source = await st.versFichierLocal(cleSource);
  try {
    const webp = await reencoderSansMetadonnees(source.chemin, width);
    await st.put(cle, webp, "image/webp");
  } finally {
    await source.nettoyer();
  }
  return cle;
}

export interface ServeOptions {
  type: string;
  filename: string;
  rangeHeader?: string | null;
  download?: boolean;
}

/** HTML, SVG, XML ou JavaScript (par type déclaré OU par extension) : contenu actif à ne pas servir inline. */
export function typeActifNavigateur(type: string, nom: string): boolean {
  return /html|svg|xml|javascript|ecmascript/i.test(type) || /\.(x?html?|svg|xml|js|mjs)$/i.test(nom);
}

/** Sert un fichier stocké (par sa clé) en streaming, avec Range/206 pour la vidéo et l'audio. */
export async function servirFichier(cle: string, opts: ServeOptions): Promise<NextResponse> {
  const st = stockage();
  let size: number;
  try {
    const infos = await st.stat(cle);
    if (!infos) throw new Error("absent");
    size = infos.taille;
  } catch {
    return NextResponse.json({ error: "Fichier manquant" }, { status: 404 });
  }

  // Types qui s'exécutent dans le navigateur (HTML, SVG, XML, JS) : jamais affichés « inline » depuis notre
  // domaine (XSS stocké par un fichier téléversé — audit sécurité 2026-11-15, constat 2).
  const actif = typeActifNavigateur(opts.type, opts.filename);
  const headers = new Headers({
    "Content-Type": actif ? "application/octet-stream" : opts.type,
    "Content-Disposition": `${opts.download || actif ? "attachment" : "inline"}; filename="${encodeURIComponent(opts.filename)}"`,
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  });

  const m = opts.rangeHeader ? /^bytes=(\d*)-(\d*)$/.exec(opts.rangeHeader.trim()) : null;
  if (m && (m[1] !== "" || m[2] !== "")) {
    let start: number;
    let end: number;
    if (m[1] === "") {
      // bytes=-N : les N derniers octets
      const n = Number(m[2]);
      start = Math.max(0, size - n);
      end = size - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    const stream = Readable.toWeb(await st.getStream(cle, { debut: start, fin: end })) as ReadableStream;
    return new NextResponse(stream, { status: 206, headers });
  }

  headers.set("Content-Length", String(size));
  const stream = Readable.toWeb(await st.getStream(cle)) as ReadableStream;
  return new NextResponse(stream, { status: 200, headers });
}
