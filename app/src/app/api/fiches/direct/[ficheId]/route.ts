import { NextResponse } from "next/server";
import { accesDirect } from "@/lib/fiches/direct/garde";
import { refusFonction } from "@/lib/acces/garde";
import { diffuserPresence, publierOps, salle } from "@/lib/fiches/direct/bus";
import { validerOperation, type Operation } from "@/lib/fiches/direct/fusion";
import { verifierLimite } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Relevé à deux en direct — PUBLIER (plan § 11).
 *
 * POST { appareil, ops?: Operation[], presence?: { cible: string | null, role: "terrain" | "bureau" }, quitter?: true }
 *   → { ok, epoque, seq, recues }
 * - ops : opérations fines du relevé (lib/fiches/direct/fusion.ts), 100 au plus par envoi ; l'auteur est REMPLACÉ par
 *   le prénom de la session (jamais celui envoyé). Un appareil « bureau » ne publie pas d'opérations (lecture seule).
 * - presence : « Jean mesure le mur 3 » ; à renvoyer toutes les 20 s (sinon effacée après 50 s).
 * - quitter : retire la présence (page fermée : `navigator.sendBeacon`).
 * N'ÉCRIT RIEN EN BASE : chaque appareil enregistre sa fiche par sa sauvegarde habituelle (enregistrerCroquis).
 *
 * GET → { ok, epoque, seq, presents } (état léger, sans les opérations).
 */
const RE_APP = /^[\w-]{1,40}$/;
const MAX_OPS = 100;
const TAILLE_MAX = 512 * 1024;

export async function POST(req: Request, { params }: { params: { ficheId: string } }) {
  const a = await accesDirect(req, params.ficheId);
  if (!a.ok) return a.reponse;
  const refusAcces = await refusFonction("fiches", req, a.orgId); // module 13 R6 (déjà fait par accesDirect ; exigé ici par le test des routes)
  if (refusAcces) return refusAcces;
  if (Number(req.headers.get("content-length") ?? "0") > TAILLE_MAX) return NextResponse.json({ ok: false, message: "Envoi trop gros." }, { status: 413 });
  const corps = (await req.json().catch(() => null)) as { appareil?: unknown; ops?: unknown; presence?: unknown; quitter?: unknown } | null;
  if (!corps || typeof corps.appareil !== "string" || !RE_APP.test(corps.appareil)) return NextResponse.json({ ok: false, message: "Envoi invalide." }, { status: 400 });
  const appareil = corps.appareil;
  const s = salle(a.orgId, params.ficheId);

  if (corps.quitter === true) {
    if (s.quitter(appareil, Date.now())) diffuserPresence(a.orgId, params.ficheId);
    return NextResponse.json({ ok: true, epoque: s.epoque, seq: s.numero, recues: 0 });
  }

  let recues = 0;
  const p = corps.presence as { cible?: unknown; role?: unknown } | undefined;
  const role = p && p.role === "bureau" ? "bureau" : "terrain";
  if (Array.isArray(corps.ops) && corps.ops.length) {
    if (role === "bureau") return NextResponse.json({ ok: false, message: "Le bureau regarde le relevé en lecture seule." }, { status: 403 });
    if (corps.ops.length > MAX_OPS) return NextResponse.json({ ok: false, message: `Trop d'opérations dans un envoi (${MAX_OPS} au plus).` }, { status: 400 });
    if (!verifierLimite(`direct:ops:${a.userId}`, 3000, 60_000).ok) return NextResponse.json({ ok: false, message: "Trop de changements en peu de temps." }, { status: 429 });
    const maintenant = Date.now();
    const ops: Operation[] = [];
    for (const x of corps.ops) {
      const op = validerOperation(x, maintenant);
      if (!op) return NextResponse.json({ ok: false, message: "Opération invalide dans l'envoi." }, { status: 400 });
      if (op.h.app !== appareil) return NextResponse.json({ ok: false, message: "Opération d'un autre appareil." }, { status: 400 });
      ops.push({ ...op, auteur: a.nom });
    }
    recues = publierOps(a.orgId, params.ficheId, ops).length;
  }
  if (p && typeof p === "object") {
    if (!verifierLimite(`direct:presence:${a.userId}`, 120, 60_000).ok) return NextResponse.json({ ok: true, epoque: s.epoque, seq: s.numero, recues });
    const cible = typeof p.cible === "string" ? p.cible.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60) || null : null;
    if (s.marquer({ appareil, userId: a.userId, nom: a.nom, cible, role }, Date.now())) diffuserPresence(a.orgId, params.ficheId);
  }
  return NextResponse.json({ ok: true, epoque: s.epoque, seq: s.numero, recues });
}

export async function GET(req: Request, { params }: { params: { ficheId: string } }) {
  const a = await accesDirect(req, params.ficheId);
  if (!a.ok) return a.reponse;
  const refusAcces = await refusFonction("fiches", req, a.orgId); // module 13 R6 (déjà fait par accesDirect ; exigé ici par le test des routes)
  if (refusAcces) return refusAcces;
  const s = salle(a.orgId, params.ficheId);
  return NextResponse.json({ ok: true, epoque: s.epoque, seq: s.numero, presents: s.presents(Date.now()) });
}
