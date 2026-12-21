/**
 * Phase 3 — getBusySlots (module gmail réel, prisma mocké).
 * Vérifie la dégradation gracieuse : sans jetons Google, le free/busy
 * retourne [] au lieu de faire échouer le booking.
 */
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  appSetting: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { appSetting: h.appSetting } }));

import { getBusySlots } from "@/lib/gmail";

describe("getBusySlots — dégradation gracieuse", () => {
  it("sans jetons Google → [] (le booking continue avec les données locales)", async () => {
    h.appSetting.findUnique.mockResolvedValue(null);
    const busy = await getBusySlots(new Date(), new Date(Date.now() + 86400000));
    expect(busy).toEqual([]);
  });
});
