import sharp from "sharp";
import exifReader from "exif-reader";

const TIMEZONE = "America/Toronto";

/** Décalage (ms) entre l'heure murale de la zone et l'UTC à un instant donné. */
function tzOffsetMs(ts: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(ts));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUTC = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return asUTC - ts;
}

/** Convertit une heure murale (composantes) de la zone Québec en instant UTC réel. */
function wallClockToDate(y: number, mo: number, d: number, h: number, mi: number, s: number): Date {
  const wall = Date.UTC(y, mo, d, h, mi, s);
  let ts = wall;
  // Deux itérations pour converger autour des changements d'heure (DST).
  for (let i = 0; i < 2; i++) ts = wall - tzOffsetMs(ts, TIMEZONE);
  return new Date(ts);
}

/**
 * Date de prise de vue (EXIF DateTimeOriginal) d'une photo, ou null.
 * L'EXIF stocke l'heure murale sans fuseau : exif-reader la parse en UTC,
 * on la réinterprète donc comme heure du Québec (sauf si OffsetTimeOriginal présent).
 * Ne lance jamais — retourne null si le fichier n'a pas d'EXIF exploitable.
 * Accepte aussi un CHEMIN (gros fichier envoyé par morceaux : sharp ne lit que l'en-tête).
 */
export async function extractTakenAt(buffer: Buffer | string): Promise<Date | null> {
  try {
    const meta = await sharp(buffer).metadata();
    if (!meta.exif) return null;
    const exif = exifReader(meta.exif);
    const raw = exif.Photo?.DateTimeOriginal ?? exif.Image?.DateTime;
    if (!(raw instanceof Date) || Number.isNaN(raw.getTime())) return null;

    // Les composantes UTC du Date retourné par exif-reader = heure murale.
    const y = raw.getUTCFullYear();
    if (y < 1990 || y > 2100) return null;

    const offset = exif.Photo?.OffsetTimeOriginal;
    if (typeof offset === "string" && /^[+-]\d{2}:\d{2}$/.test(offset)) {
      // Le téléphone a fourni le fuseau — instant exact reconstructible.
      const iso = `${y}-${String(raw.getUTCMonth() + 1).padStart(2, "0")}-${String(raw.getUTCDate()).padStart(2, "0")}T${String(raw.getUTCHours()).padStart(2, "0")}:${String(raw.getUTCMinutes()).padStart(2, "0")}:${String(raw.getUTCSeconds()).padStart(2, "0")}${offset}`;
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) return d;
    }

    return wallClockToDate(y, raw.getUTCMonth(), raw.getUTCDate(), raw.getUTCHours(), raw.getUTCMinutes(), raw.getUTCSeconds());
  } catch {
    return null;
  }
}
