import { describe, expect, it } from "vitest";
import { adressePrivee, verifierUrl, UrlRefusee } from "./site-sur";

const resolveur = (ip: string) => (async () => [{ address: ip, family: ip.includes(":") ? 6 : 4 }]) as never;

describe("téléchargement prudent d'un site (R18)", () => {
  it("adresses non publiques reconnues", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.50", "172.20.0.5", "169.254.169.254", "100.64.1.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:192.168.1.1"]) expect(adressePrivee(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "142.250.72.14", "2606:4700::1111"]) expect(adressePrivee(ip), ip).toBe(false);
  });
  it("refuse protocole, port, identifiants, hôte privé ; accepte un site public", async () => {
    await expect(verifierUrl("file:///etc/passwd", resolveur("8.8.8.8"))).rejects.toBeInstanceOf(UrlRefusee);
    await expect(verifierUrl("http://exemple.ca:8080/", resolveur("8.8.8.8"))).rejects.toThrow(/port/);
    await expect(verifierUrl("https://a:b@exemple.ca/", resolveur("8.8.8.8"))).rejects.toThrow(/identifiants/);
    await expect(verifierUrl("https://interne.exemple.ca/", resolveur("10.0.0.4"))).rejects.toThrow(/non publique/);
    await expect(verifierUrl("http://169.254.169.254/latest/meta-data", resolveur("8.8.8.8"))).rejects.toThrow(/non publique/);
    await expect(verifierUrl("http://[::1]/", resolveur("8.8.8.8"))).rejects.toThrow(/non publique/);
    expect((await verifierUrl("https://exemple.ca/a", resolveur("142.250.72.14"))).hostname).toBe("exemple.ca");
  });
});
