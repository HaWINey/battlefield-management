import { getLlm, extractJson, type LlmMessage } from "../src/lib/llm";
import { buildSystemPrompt, type AiResponse } from "../src/lib/lead-prompt";
import { getIdentite } from "../src/lib/organisation/parametres";

// Conversation simulée d'un nouveau client (581-555-0100).
const clientTurns = [
  "Allo! j'ai vu votre pub Facebook, je veux refaire mon entrée d'auto en pavé uni",
  "C'est à Lévis, secteur Saint-Romuald. Environ 600 pieds carrés",
  "Le plus vite possible cet été, mon budget est autour de 15 000$",
  "Oui parfait, je suis disponible en avant-midi",
];

async function main() {
  const llm = getLlm();
  console.log(`\n📱 Démo IA — nouveau client (581-555-0100) · provider: ${llm.name}\n${"─".repeat(64)}`);
  const history: LlmMessage[] = [];
  let collecte: Record<string, unknown> = {};

  for (let i = 0; i < clientTurns.length; i++) {
    const msg = clientTurns[i];
    history.push({ role: "user", content: msg });
    console.log(`\n👤 CLIENT : ${msg}`);

    const system = buildSystemPrompt(await getIdentite(), collecte, "");
    const t = Date.now();
    const raw = await llm.complete({ system, messages: history, json: true, temperature: 0.3, maxTokens: 700 });
    const q = extractJson<AiResponse>(raw);
    const secs = ((Date.now() - t) / 1000).toFixed(1);
    if (!q) { console.log("⚠️ JSON illisible:", raw.slice(0, 200)); continue; }

    history.push({ role: "assistant", content: q.reply });
    const nonNull: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(q.fields ?? {})) { if (v !== null) nonNull[k] = v; }
    collecte = { ...collecte, ...nonNull };

    console.log(`🤖 OPERATRICE  : ${q.reply}`);
    console.log(`   └─ status=${q.lead_status} · action=${q.next_action}  (${secs}s)`);
  }
  console.log(`\n${"─".repeat(64)}\n✅ Données qualifiées : ${JSON.stringify(collecte)}\n`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
