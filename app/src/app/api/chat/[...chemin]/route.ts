import { refusFonction } from "@/lib/acces/garde";
import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import {
  ajouterMembres, creerCanal, envoyer, ErreurChat, etat, marquerLu, messages, modifier, moiActif, ouvrirPrive,
  parcourir, pastille, quitter, reagir, reglerCanal, rejoindre, supprimer, unMessage, type Moi,
} from "@/lib/chat/service";
import { adressePushPermise, clePubliquePush } from "@/lib/chat/push";
import { texteLisible } from "@/lib/chat/texte";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * API du chat d'équipe. /api n'est pas couvert par le middleware : la session (et le compte
 * ACTIF) sont vérifiés ici, une fois pour toutes les routes. Les contrôles d'accès fins
 * (membre du canal, auteur du message…) sont dans lib/chat/service.ts.
 */

type Ctx = { moi: Moi; req: Request; p: string[] };
type Gestion = (c: Ctx) => Promise<unknown>;

const json = async (req: Request) => {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    throw new ErreurChat(400, "Requête invalide.");
  }
};
const ok = { ok: true };

const ROUTES: { m: string; motif: RegExp; f: Gestion }[] = [
  { m: "GET", motif: /^etat$/, f: ({ moi }) => etat(moi) },
  { m: "GET", motif: /^pastille$/, f: async ({ moi }) => ({ total: await pastille(moi) }) },
  { m: "GET", motif: /^parcourir$/, f: ({ moi }) => parcourir(moi) },
  { m: "POST", motif: /^canaux$/, f: async ({ moi, req }) => { const b = await json(req); return { id: await creerCanal(moi, { nom: b.nom, sujet: b.sujet, membres: b.membres }) }; } },
  { m: "POST", motif: /^prive$/, f: async ({ moi, req }) => ({ id: await ouvrirPrive(moi, (await json(req)).userIds) }) },
  { m: "PATCH", motif: /^canaux\/([\w-]+)$/, f: async ({ moi, req, p }) => { await reglerCanal(moi, p[0], await json(req)); return ok; } },
  {
    m: "GET", motif: /^canaux\/([\w-]+)\/messages$/,
    f: ({ moi, req, p }) => { const u = new URL(req.url).searchParams; return messages(moi, p[0], { avant: u.get("avant"), fil: u.get("fil") }); },
  },
  {
    m: "POST", motif: /^canaux\/([\w-]+)\/messages$/,
    f: async ({ moi, req, p }) => {
      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        throw new ErreurChat(400, "Envoi invalide.");
      }
      const fichiers = form.getAll("fichiers").filter((f): f is File => f instanceof File);
      return envoyer(moi, p[0], { texte: form.get("texte") ?? "", parentId: (form.get("parentId") as string) || null, fichiers });
    },
  },
  { m: "POST", motif: /^canaux\/([\w-]+)\/lu$/, f: async ({ moi, p }) => { await marquerLu(moi, p[0]); return ok; } },
  { m: "POST", motif: /^canaux\/([\w-]+)\/rejoindre$/, f: async ({ moi, p }) => { await rejoindre(moi, p[0]); return ok; } },
  { m: "POST", motif: /^canaux\/([\w-]+)\/quitter$/, f: async ({ moi, p }) => { await quitter(moi, p[0]); return ok; } },
  { m: "POST", motif: /^canaux\/([\w-]+)\/membres$/, f: async ({ moi, req, p }) => { await ajouterMembres(moi, p[0], (await json(req)).userIds); return ok; } },
  { m: "GET", motif: /^messages\/([\w-]+)$/, f: ({ moi, p }) => unMessage(moi, p[0]) },
  { m: "PATCH", motif: /^messages\/([\w-]+)$/, f: async ({ moi, req, p }) => modifier(moi, p[0], (await json(req)).texte) },
  { m: "DELETE", motif: /^messages\/([\w-]+)$/, f: async ({ moi, p }) => { await supprimer(moi, p[0]); return ok; } },
  { m: "POST", motif: /^messages\/([\w-]+)\/reactions$/, f: async ({ moi, req, p }) => { await reagir(moi, p[0], (await json(req)).emoji); return ok; } },
  { m: "GET", motif: /^push$/, f: async () => ({ cle: clePubliquePush() }) },
  {
    m: "POST", motif: /^push$/,
    f: async ({ moi, req }) => {
      const b = await json(req);
      const cles = (b.keys ?? {}) as Record<string, unknown>;
      if (!clePubliquePush()) throw new ErreurChat(503, "Notifications téléphone pas encore configurées sur le serveur.");
      if (!adressePushPermise(b.endpoint) || typeof cles.p256dh !== "string" || typeof cles.auth !== "string" || cles.p256dh.length > 200 || cles.auth.length > 100)
        throw new ErreurChat(400, "Abonnement invalide.");
      const appareil = (req.headers.get("user-agent") ?? "").slice(0, 200) || null;
      // endpoint = identifiant du navigateur, UNIQUE GLOBAL (lot 6) : un navigateur déjà abonné dans une autre
      // organisation (changement d'organisation active) y est retiré, puis abonné dans l'organisation active.
      await prismaPlateforme.$executeRaw`DELETE FROM "PushAbonnement" WHERE endpoint = ${b.endpoint} AND "organizationId" <> ${moi.orgId}`;
      await prismaPourOrg(prisma, moi.orgId).pushAbonnement.upsert({
        where: { endpoint: b.endpoint },
        create: { organizationId: moi.orgId, userId: moi.id, endpoint: b.endpoint, p256dh: cles.p256dh, auth: cles.auth, appareil },
        update: { userId: moi.id, p256dh: cles.p256dh, auth: cles.auth, appareil },
      });
      return ok;
    },
  },
  {
    m: "DELETE", motif: /^push$/,
    f: async ({ moi, req }) => {
      const b = await json(req);
      if (typeof b.endpoint === "string") await prismaPourOrg(prisma, moi.orgId).pushAbonnement.deleteMany({ where: { endpoint: b.endpoint, userId: moi.id } });
      return ok;
    },
  },
  { m: "GET", motif: /^push\/apercu$/, f: ({ moi }) => apercu(moi) },
];

/** Ce que la notification du téléphone affiche : le dernier message non lu qui la justifie. */
async function apercu(moi: Moi) {
  const m = await prismaPourOrg(prisma, moi.orgId).chatMessage.findFirst({
    where: {
      supprimeLe: null,
      auteurId: { not: moi.id },
      OR: [
        { mentions: { some: { userId: moi.id } } },
        { parentId: null, canal: { type: "PRIVE", membres: { some: { userId: moi.id, sourdine: false } } } },
      ],
      canal: { membres: { some: { userId: moi.id } } },
      createdAt: { gt: new Date(Date.now() - 24 * 3600_000) },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, texte: true, canalId: true, parentId: true, auteur: { select: { name: true } }, canal: { select: { type: true, nom: true } }, _count: { select: { piecesJointes: true } } },
  });
  if (!m) return { titre: "Battlefield", corps: "Nouveau message", url: "/chat" };
  const ids = [...m.texte.matchAll(/<@([a-z0-9]{8,40})>/g)].map((x) => x[1]);
  const noms = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  let corps = texteLisible(m.texte, noms).replace(/\s+/g, " ").trim();
  if (corps.length > 140) corps = corps.slice(0, 139) + "…";
  if (!corps) corps = m._count.piecesJointes > 1 ? `${m._count.piecesJointes} fichiers` : "Un fichier";
  const auteur = m.auteur?.name ?? "Quelqu'un";
  return {
    titre: m.canal.type === "PRIVE" ? auteur : `${auteur} dans #${m.canal.nom}`,
    corps,
    url: `/chat?c=${m.canalId}${m.parentId ? `&fil=${m.parentId}` : ""}`,
    tag: m.canalId,
  };
}

/** Requête modifiante venue d'un autre site → refusée (en plus des cookies SameSite). */
function origineEtrangere(req: Request) {
  const o = req.headers.get("origin");
  if (!o) return false;
  try {
    const h = new URL(o).host;
    const permis = [req.headers.get("x-forwarded-host"), req.headers.get("host"), process.env.AUTH_URL ? new URL(process.env.AUTH_URL).host : null];
    return !permis.includes(h);
  } catch {
    return true;
  }
}

async function traiter(req: Request, { params }: { params: { chemin: string[] } }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("chat_interne", req); // module 13 R6
  if (refusAcces) return refusAcces;
  const moi = await moiActif(session.user.id);
  if (!moi) return NextResponse.json({ error: "Compte désactivé" }, { status: 403 });
  if (req.method !== "GET" && origineEtrangere(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });

  const chemin = (params.chemin ?? []).join("/");
  for (const r of ROUTES) {
    if (r.m !== req.method) continue;
    const x = chemin.match(r.motif);
    if (!x) continue;
    try {
      return NextResponse.json(await r.f({ moi, req, p: x.slice(1) }), { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      if (e instanceof ErreurChat) return NextResponse.json({ error: e.message }, { status: e.statut });
      journal.error(`[chat] ${req.method} ${chemin} :`, e);
      return NextResponse.json({ error: "Erreur du serveur." }, { status: 500 });
    }
  }
  return NextResponse.json({ error: "Introuvable" }, { status: 404 });
}

export { traiter as GET, traiter as POST, traiter as PATCH, traiter as DELETE };
