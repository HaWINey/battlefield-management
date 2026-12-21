import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { getClientsForSelect, getUsersForSelect } from "@/lib/queries";
import { getIdentite } from "@/lib/organisation/parametres";
import { estFenetreCreation, ROLES_CREATIONS_FENETRE } from "@/lib/commandes";

export const dynamic = "force-dynamic";

/** Leads proposés pour un nouveau rendez-vous : les plus récemment touchés, non gagnés / perdus / archivés. */
const MAX_LEADS_RDV = 300;

/**
 * Créations depuis ⌘K (L3-07) : listes dont la fenêtre a besoin, chargées À L'OUVERTURE par GET (une action serveur
 * viderait le cache de préchargement des pages). Lecture seule, organisation de la session (prismaOrg), bureau seulement.
 * `?f=lead` : clients + employés ; `?f=tache` : employés + soi ; `?f=rdv` : leads actifs + signature des communications.
 */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ erreur: "non connecté" }, { status: 401 });
  if (!ROLES_CREATIONS_FENETRE.includes(user.role)) return NextResponse.json({ erreur: "interdit" }, { status: 403 });
  const f = new URL(request.url).searchParams.get("f");
  if (!estFenetreCreation(f)) return NextResponse.json({ erreur: "fenêtre inconnue" }, { status: 400 });
  const entetes = { "Cache-Control": "no-store" };

  if (f === "lead") {
    const [clients, users] = await Promise.all([getClientsForSelect(), getUsersForSelect()]);
    return NextResponse.json({ ok: true, clients, users }, { headers: entetes });
  }
  if (f === "tache") {
    return NextResponse.json({ ok: true, users: await getUsersForSelect(), moiId: user.id }, { headers: entetes });
  }
  if (f === "rdv") {
    const { db } = await prismaOrg();
    const [leads, identite] = await Promise.all([
      db.lead.findMany({
        where: { stage: { notIn: ["GAGNE", "PERDU"] }, archivedAt: null },
        orderBy: { updatedAt: "desc" },
        take: MAX_LEADS_RDV,
        select: { id: true, title: true, address: true, city: true, rdvAt: true, rdvType: true, contacts: { select: { email: true } } },
      }),
      getIdentite(),
    ]);
    return NextResponse.json(
      {
        ok: true,
        signature: identite.signature,
        leads: leads.map((l) => ({
          id: l.id,
          titre: l.title,
          ville: l.city,
          endroit: [l.address, l.city].filter(Boolean).join(", "),
          rdvAt: l.rdvAt ? l.rdvAt.toISOString() : null,
          rdvType: l.rdvType,
          aCourriel: l.contacts.some((c) => !!c.email),
        })),
      },
      { headers: entetes },
    );
  }
  // « client » : la fenêtre n'a besoin d'aucune liste.
  return NextResponse.json({ ok: true }, { headers: entetes });
}
