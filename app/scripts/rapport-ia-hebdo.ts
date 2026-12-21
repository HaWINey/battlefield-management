// Rapport hebdomadaire des IA qui parlent aux leads (Jean par texto, agent Messenger / Instagram) — 2026-11-22.
// Lancé par le cron de admin le lundi 8 h : sh scripts/crm-script.sh app/scripts/rapport-ia-hebdo.ts [--envoyer]
// Sans --envoyer : affiche seulement. Lecture seule de la base ; envoie un courriel à l'admin (boîte de la plateforme).
import { avecOrganisation } from "../src/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "../src/lib/organisation/parametres";
import { prismaOrg } from "../src/lib/organisation/db";
import { sendEmailPlateforme } from "../src/lib/gmail";

const JOURS = 7;
const ENVOYER = process.argv.includes("--envoyer");

async function main() {
  const { db } = await prismaOrg();
  const depuis = new Date(Date.now() - JOURS * 24 * 3600_000);

  const leads = await db.lead.findMany({ where: { createdAt: { gte: depuis }, archivedAt: null }, select: { id: true, title: true, source: true } });
  const parSource = new Map<string, number>();
  for (const l of leads) parSource.set(l.source ?? "?", (parSource.get(l.source ?? "?") ?? 0) + 1);

  const todos = await db.todo.findMany({ where: { createdAt: { gte: depuis } }, select: { titre: true, description: true, leadId: true } });
  const rdvIa = todos.filter((t) => /^✅ (Visite|Appel) réservé par l'agent IA|^✅ (RDV|Appel) confirmé/.test(t.titre));
  const passages = todos.filter((t) => t.leadId && /^(🤝|📅|⚠️ Créneau|🔁)/.test(t.titre) && !/partenaire|sous-traitant|référencement/i.test(t.titre));

  // Clients restés sans réponse : dernier message = le client, il y a plus de 2 h.
  const recents = await db.leadMessage.findMany({
    where: { createdAt: { gte: depuis }, channel: "SMS" },
    orderBy: { createdAt: "asc" },
    select: { leadId: true, direction: true, body: true, createdAt: true, lead: { select: { title: true } } },
  });
  const dernier = new Map<string, (typeof recents)[number]>();
  for (const m of recents) dernier.set(m.leadId, m);
  const sansReponse = [...dernier.values()].filter(
    (m) => m.direction === "INBOUND" && Date.now() - m.createdAt.getTime() > 2 * 3600_000 && !/^(a attribué|a aimé|merci|ok|parfait|👍)/i.test(m.body.trim()),
  );

  // Doublons : deux textos sortants identiques au même client en moins de 10 minutes.
  const doublons: string[] = [];
  const precedent = new Map<string, { body: string; t: number }>();
  for (const m of recents.filter((x) => x.direction === "OUTBOUND")) {
    const p = precedent.get(m.leadId);
    if (p && p.body === m.body && m.createdAt.getTime() - p.t < 10 * 60_000) doublons.push(m.lead.title);
    precedent.set(m.leadId, { body: m.body, t: m.createdAt.getTime() });
  }

  const lignes = [
    `Rapport des IA — 7 derniers jours`,
    ``,
    `Nouveaux leads : ${leads.length} (${[...parSource].map(([s, n]) => `${s} ${n}`).join(", ") || "aucun"})`,
    `Rendez-vous pris par l'IA : ${rdvIa.length}`,
    ...rdvIa.map((t) => `  • ${t.titre.slice(0, 140)}`),
    `Passages à l'équipe : ${passages.length}`,
    ...passages.map((t) => `  • ${t.titre.slice(0, 140)}`),
    `Clients restés sans réponse (texto) : ${sansReponse.length}`,
    ...sansReponse.map((m) => `  • ${m.lead.title} : « ${m.body.slice(0, 100)} »`),
    `Textos en double : ${doublons.length}${doublons.length ? ` (${[...new Set(doublons)].join(", ")})` : ""}`,
  ];
  const texte = lignes.join("\n");
  console.log(texte);
  if (ENVOYER) {
    const html = `<pre style="font-family:inherit;white-space:pre-wrap">${texte.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`;
    await sendEmailPlateforme({ to: process.env.NOTIFY_ADMIN_EMAIL || "admin@exemple.ca", subject: "Rapport hebdo des IA (leads)", html });
    console.log("→ envoyé");
  }
}

avecOrganisation(ORG_OPERATEUR_ID, main).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
