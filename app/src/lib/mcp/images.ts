/**
 * Images dans les réponses du connecteur MCP : un outil ou une action du pont renvoie `_images: [{ mimeType, base64, titre? }]`
 * en plus de ses champs ; serveur.ts les envoie en blocs image (Claude les VOIT) et les retire du texte.
 */
export interface ImageOutil {
  mimeType: string;
  base64: string;
  titre?: string;
}
export const MAX_IMAGES = 8;
/** Sépare les images (`_images`) du reste du résultat (fonction pure, testée). */
export function separerImages(data: unknown): { data: unknown; images: ImageOutil[] } {
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray((data as { _images?: unknown })._images)) return { data, images: [] };
  const { _images, ...reste } = data as { _images: unknown[] } & Record<string, unknown>;
  const images = _images
    .filter((i): i is ImageOutil => !!i && typeof i === "object" && typeof (i as ImageOutil).base64 === "string" && /^image\/(jpeg|png|webp|gif)$/.test(String((i as ImageOutil).mimeType)))
    .slice(0, MAX_IMAGES);
  return { data: { ...reste, images_jointes: images.map((i, n) => i.titre ?? `image ${n + 1}`) }, images };
}
