import { GardeFonction } from "@/components/acces/garde-fonction";

/** QR sur chaque machine (L9-05) : section gardée par la fonction « flotte ». */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="flotte">{children}</GardeFonction>;
}
