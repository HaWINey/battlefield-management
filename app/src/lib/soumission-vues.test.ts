import { describe, expect, it } from "vitest";
import { empreinteNavigateur, estRobot } from "./soumission-vues";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

describe("ouvertures du lien de soumission", () => {
  it("compte un vrai navigateur", () => {
    expect(estRobot(IPHONE)).toBe(false);
    expect(estRobot("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toBe(false);
  });
  it("ignore les aperçus de liens et les robots", () => {
    for (const ua of [null, "", "facebookexternalhit/1.1", "Mozilla/5.0 (compatible; Googlebot/2.1)", "WhatsApp/2.23", "TelegramBot (like TwitterBot)", "curl/8.5", "Mozilla/5.0 HeadlessChrome/120"]) {
      expect(estRobot(ua)).toBe(true);
    }
  });
  it("empreinte stable, courte, différente par navigateur", () => {
    expect(empreinteNavigateur(IPHONE)).toBe(empreinteNavigateur(IPHONE));
    expect(empreinteNavigateur(IPHONE)).toHaveLength(16);
    expect(empreinteNavigateur(IPHONE)).not.toBe(empreinteNavigateur("autre"));
  });
});
