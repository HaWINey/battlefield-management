import { describe, expect, it } from "vitest";
import { debutsDuJour, instantQuebec, partiesQuebec, plageEnConflit, plagesGoogleExternes } from "./availability";

describe("heures de Québec des créneaux", () => {
  it("17 h à Québec = 22 h UTC en hiver, 21 h UTC en été", () => {
    expect(instantQuebec(2026, 11, 11, 17).toISOString()).toBe("2026-11-11T22:00:00.000Z");
    expect(instantQuebec(2026, 7, 1, 17, 30).toISOString()).toBe("2026-07-01T21:30:00.000Z");
  });
  it("le jour civil suit Québec, pas UTC", () => {
    // 02 h UTC le 12 = 21 h le 11 à Québec.
    expect(partiesQuebec(new Date("2026-11-12T02:00:00Z"))).toMatchObject({ annee: 2026, mois: 11, jour: 11, heure: 21 });
  });
  it("changement d'heure : 17 h reste 17 h la veille et le lendemain", () => {
    for (const [m, j] of [[10, 31], [11, 1], [11, 2], [3, 7], [3, 8], [3, 9]] as const) {
      expect(partiesQuebec(instantQuebec(2026, m, j, 17))).toMatchObject({ mois: m, jour: j, heure: 17, minute: 0 });
    }
  });
});

describe("L2A-18 — débuts d'une journée", () => {
  const jour = (h: number, m: number) => instantQuebec(2031, 3, 12, h, m);
  const hm = (d: Date) => { const q = partiesQuebec(d); return `${q.heure}:${String(q.minute).padStart(2, "0")}`; };
  it("plages désordonnées et qui se chevauchent → débuts triés, sans doublon", () => {
    const d = debutsDuJour([{ heureDebut: "13:00", heureFin: "15:00" }, { heureDebut: "09:00", heureFin: "11:00" }, { heureDebut: "10:00", heureFin: "14:00" }], 60, jour);
    expect(d.map(hm)).toEqual(["9:00", "10:00", "11:00", "12:00", "13:00", "14:00"]);
  });
  it("plages décalées qui se chevauchent : toujours dans l'ordre", () => {
    const d = debutsDuJour([{ heureDebut: "08:00", heureFin: "10:00" }, { heureDebut: "08:15", heureFin: "09:15" }], 30, jour);
    expect(d.map(hm)).toEqual(["8:00", "8:15", "8:30", "8:45", "9:00", "9:30"]);
  });
});

describe("L2A-17 — plages Google des RDV du CRM", () => {
  const debut = new Date("2031-03-12T14:00:00.000Z");
  const plage = (eventId?: string, crm?: boolean) => ({ start: debut, end: new Date(debut.getTime() + 30 * 60_000), ...(eventId ? { eventId } : {}), ...(crm ? { crm } : {}) });
  it("événement d'un RDV confirmé du CRM (même id, même heure) : écarté (déjà dans l'horaire, avec sa personne)", () => {
    expect(plagesGoogleExternes([plage("g1", true)], [{ googleEventId: "g1", dateHeure: debut }])).toEqual([]);
  });
  it("événement externe : bloque toujours", () => {
    expect(plagesGoogleExternes([plage("ext")], [{ googleEventId: "g1", dateHeure: debut }])).toHaveLength(1);
    expect(plagesGoogleExternes([plage()], [])).toHaveLength(1);
  });
  it("dans le doute, reste occupé : marque « crm » sans rendez-vous connu, ou RDV déplacé que Google n'a pas suivi", () => {
    expect(plagesGoogleExternes([plage("g2", true)], [])).toHaveLength(1);
    expect(plagesGoogleExternes([plage("g1", true)], [{ googleEventId: "g1", dateHeure: new Date(debut.getTime() + 3_600_000) }])).toHaveLength(1);
  });
});

describe("L2A-18 — plage qui chevauche", () => {
  const p = (heureDebut: string, heureFin: string, typeRdv = "tous", userId: string | null = null, jourSemaine = 1) => ({ jourSemaine, heureDebut, heureFin, typeRdv, userId });
  it("même jour, même personne, même type, qui se chevauchent → conflit", () => {
    expect(plageEnConflit(p("10:00", "14:00"), [p("08:00", "12:00")])).toMatchObject({ heureDebut: "08:00" });
  });
  it("bout à bout, autre jour, autre personne ou autre type → permis", () => {
    expect(plageEnConflit(p("12:00", "14:00"), [p("08:00", "12:00")])).toBeNull();
    expect(plageEnConflit(p("10:00", "14:00"), [p("08:00", "12:00", "tous", null, 2)])).toBeNull();
    expect(plageEnConflit(p("10:00", "14:00", "tous", "u1"), [p("08:00", "12:00")])).toBeNull();
    expect(plageEnConflit(p("10:00", "14:00", "appel"), [p("08:00", "20:00", "tous")])).toBeNull();
  });
});
