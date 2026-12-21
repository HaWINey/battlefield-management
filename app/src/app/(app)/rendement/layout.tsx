import { GardeFonction } from "@/components/acces/garde-fonction";

/** L7-02 : page Rendement, gardée par la même fonction que /marketing-analyse (« site_web », lib/acces/fonctions.ts). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="site_web">{children}</GardeFonction>;
}
