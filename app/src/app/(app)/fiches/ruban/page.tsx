import { requireRole } from "@/lib/session";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EtiquettesP1L } from "../reekon/etiquettes";
import { EssaiRuban } from "./essai";
import { EssaiDirectJournal } from "./essai-direct-journal";
import { GarderReleve } from "../[id]/croquis/terrain/garder-releve";

export const dynamic = "force-dynamic";

/** Brancher le ruban Bluetooth (mode clavier ou Bluetooth direct), voir exactement ce qu'il envoie, imprimer des étiquettes. */
export default async function RubanPage() {
  await requireRole("ADMIN", "OFFICE");
  await exigerFonctionActive("fiches");
  return (
    <Tabs defaultValue="clavier" className="mx-auto max-w-2xl">
      <GarderReleve />
      <TabsList className="grid h-14 w-full grid-cols-3">
        <TabsTrigger value="clavier" className="h-12">Mode clavier</TabsTrigger>
        <TabsTrigger value="direct" className="h-12">Bluetooth direct</TabsTrigger>
        <TabsTrigger value="etiquettes" className="h-12">Étiquettes</TabsTrigger>
      </TabsList>
      <TabsContent value="clavier"><EssaiRuban /></TabsContent>
      <TabsContent value="direct"><EssaiDirectJournal /></TabsContent>
      <TabsContent value="etiquettes"><EtiquettesP1L /></TabsContent>
    </Tabs>
  );
}
