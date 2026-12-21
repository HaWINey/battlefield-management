import { GardeFonction } from "@/components/acces/garde-fonction";

/** Reçus du terrain (scanner de factures, 2026-12-17) : section gardée par la fonction « ia_ocr_documents ». */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <GardeFonction cle="ia_ocr_documents">{children}</GardeFonction>;
}
