import { describe, expect, it } from "vitest";
import { remplacerDansTx, type TxInsights } from "./synchro-pub";

type Ligne = Record<string, unknown> & { date: Date; platform: string; level?: string };

/** Faux client : deux tables en mémoire, deleteMany sur platform + plage de dates (+ niveaux). */
function fauxTx(insights: Ligne[], details: Ligne[]) {
  const garde = (l: Ligne, w: Record<string, unknown>) => {
    const d = w.date as { gte: Date; lte: Date };
    const niveaux = (w.level as { in: string[] } | undefined)?.in;
    return l.platform === w.platform && l.date >= d.gte && l.date <= d.lte && (!niveaux || niveaux.includes(l.level as string));
  };
  const table = (lignes: Ligne[]) => ({
    async deleteMany({ where }: { where: Record<string, unknown> }) {
      const avant = lignes.length;
      const restent = lignes.filter((l) => !garde(l, where));
      lignes.splice(0, lignes.length, ...restent);
      return { count: avant - restent.length };
    },
    async createMany({ data }: { data: Record<string, unknown>[] }) {
      lignes.push(...(data as Ligne[]));
      return { count: data.length };
    },
  });
  return { adInsight: table(insights), adInsightDetail: table(details) } satisfies TxInsights;
}

const jour = (d: string) => new Date(`${d}T00:00:00.000Z`);

describe("remplacerDansTx (L2A-40)", () => {
  it("une journée absente de la réponse est supprimée ; hors plage et autre plateforme intactes", async () => {
    const insights: Ligne[] = [
      { platform: "META", date: jour("2026-12-10"), campaignId: "c1", spend: "50.00" }, // remboursée : absente de la réponse
      { platform: "META", date: jour("2026-12-11"), campaignId: "c1", spend: "40.00" },
      { platform: "META", date: jour("2026-11-01"), campaignId: "c1", spend: "10.00" }, // hors plage
      { platform: "GOOGLE", date: jour("2026-12-10"), campaignId: "g1", spend: "5.00" }, // autre plateforme
    ];
    const details: Ligne[] = [
      { platform: "META", level: "AD", date: jour("2026-12-10"), externalId: "ad1" },
      { platform: "META", level: "ADSET", date: jour("2026-12-10"), externalId: "set1" }, // niveau non écrit par Meta
    ];
    const tx = fauxTx(insights, details);
    const r = await remplacerDansTx(
      tx,
      "org1",
      "META",
      { debut: "2026-12-05", fin: "2026-12-16" },
      [{ date: "2026-12-11", campaignId: "c1", campaignName: "C1", spend: 38.5, impressions: 100, clicks: 3, leads: 1 }],
      [{ level: "AD", date: "2026-12-11", externalId: "ad1", campaignId: "c1", spend: 38.5, impressions: 100, clicks: 3, leads: 1 }],
      ["AD"],
    );
    expect(r).toEqual({ campagnes: 1, details: 1, supprimees: 3 });
    expect(insights.filter((l) => l.platform === "META" && l.date.getTime() === jour("2026-12-10").getTime())).toEqual([]);
    expect(insights.find((l) => l.date.getTime() === jour("2026-12-11").getTime())).toMatchObject({ spend: "38.50", organizationId: "org1" });
    expect(insights.some((l) => l.date.getTime() === jour("2026-11-01").getTime())).toBe(true);
    expect(insights.some((l) => l.platform === "GOOGLE")).toBe(true);
    expect(details.map((l) => l.externalId).sort()).toEqual(["ad1", "set1"]);
  });
  it("doublon d'une réponse paginée : une seule ligne (la dernière)", async () => {
    const insights: Ligne[] = [];
    const tx = fauxTx(insights, []);
    const c = { date: "2026-12-11", campaignId: "c1", campaignName: "C1", impressions: 1, clicks: 0, leads: 0 };
    await remplacerDansTx(tx, "org1", "GOOGLE", { debut: "2026-12-01", fin: "2026-12-16" }, [{ ...c, spend: 1 }, { ...c, spend: 2 }], [], ["AD"]);
    expect(insights).toHaveLength(1);
    expect(insights[0]).toMatchObject({ spend: "2.00" });
  });
});
