import { GardeFonction } from "@/components/acces/garde-fonction";

/** Module Camions et santé-sécurité (2026-12-11) : section gardée par la fonction « securite ». */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="securite">{children}</GardeFonction>;
}
