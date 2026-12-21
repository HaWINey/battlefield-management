import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { motifRefus } from "./rendu";

describe("contrôle de la photo", () => {
  it("refuse une personne, une mauvaise pièce, une photo de mauvaise qualité", () => {
    expect(motifRefus({ room_type: "cuisine", has_people: true, quality_ok: true, has_text_overlay: false }, "cuisine")).toContain("personne");
    expect(motifRefus({ room_type: "salon", has_people: false, quality_ok: true, has_text_overlay: false }, "cuisine")).toContain("une cuisine");
    expect(motifRefus({ room_type: "cuisine", has_people: false, quality_ok: false, has_text_overlay: false }, "cuisine")).toContain("trop sombre");
    expect(motifRefus({ room_type: "pas_une_piece", has_people: false, quality_ok: true, has_text_overlay: false }, "salon")).toContain("ne semble pas montrer une pièce");
    expect(motifRefus({ room_type: "cuisine", has_people: false, quality_ok: true, has_text_overlay: false }, "cuisine")).toBeNull();
  });
  it("un sous-sol fini classé « salon » et une pièce de vie classée « autre » sont acceptés", () => {
    expect(motifRefus({ room_type: "salon", has_people: false, quality_ok: true, has_text_overlay: false }, "sous_sol")).toBeNull();
    expect(motifRefus({ room_type: "autre", has_people: false, quality_ok: true, has_text_overlay: false }, "salon")).toBeNull();
    expect(motifRefus({ room_type: "cuisine", has_people: false, quality_ok: true, has_text_overlay: false }, "sous_sol")).toContain("un sous-sol");
    expect(motifRefus({ room_type: "salon", has_people: false, quality_ok: true, has_text_overlay: false }, "salle_de_bain")).toContain("une salle de bain");
  });
});
