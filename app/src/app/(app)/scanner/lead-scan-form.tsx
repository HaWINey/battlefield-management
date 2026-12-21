"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Camera, FileUp, Loader2, Sparkles, UserPlus, Check, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { LeadScanData, LeadScanSource } from "@/lib/lead-scan-ai";
import { leadSourceLabel } from "@/lib/labels";
import { createLeadFromScan } from "./actions";
import { NomAssistant, nomAssistant } from "@/lib/organisation/voix";

export function LeadScanForm({ operatrice = true, textosActifs = true }: { operatrice?: boolean; textosActifs?: boolean } = {}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [texte, setTexte] = useState("");
  const [data, setData] = useState<LeadScanData | null>(null);
  const [texterChoisi, setTexterMaintenant] = useState(true);
  // Sans Twilio, jamais de texto (la case est masquée) ; le premier courriel part seul s'il y a une adresse.
  const texterMaintenant = textosActifs && texterChoisi;
  const [leadCree, setLeadCree] = useState<{ id: string; sms?: string } | null>(null);

  const [nom, setNom] = useState("");
  const [telephone, setTelephone] = useState("");
  const [courriel, setCourriel] = useState("");
  const [adresse, setAdresse] = useState("");
  const [ville, setVille] = useState("");
  const [codePostal, setCodePostal] = useState("");
  const [projet, setProjet] = useState("");
  const [telephone2, setTelephone2] = useState("");
  const [description, setDescription] = useState("");
  const [budget, setBudget] = useState("");
  const [echeancier, setEcheancier] = useState("");
  const [typePropriete, setTypePropriete] = useState("");
  const [statutClient, setStatutClient] = useState("");
  const [disponibilite, setDisponibilite] = useState("");
  const [source, setSource] = useState<LeadScanSource | "">("");
  const [plateforme, setPlateforme] = useState("");
  const [referenceExterne, setReferenceExterne] = useState("");
  const [coutLead, setCoutLead] = useState("");

  function applyData(d: LeadScanData) {
    setData(d);
    setLeadCree(null);
    setNom(d.nom ?? "");
    setTelephone(d.telephone ?? "");
    setCourriel(d.courriel ?? "");
    setAdresse(d.adresse ?? "");
    setVille(d.ville ?? "");
    setCodePostal(d.codePostal ?? "");
    setProjet(d.projet ?? "");
    setTelephone2(d.telephone2 ?? "");
    setDescription(d.description ?? "");
    setBudget(d.budget ?? "");
    setEcheancier(d.echeancier ?? "");
    setTypePropriete(d.typePropriete ?? "");
    setStatutClient(d.statutClient ?? "");
    setDisponibilite(d.disponibilite ?? "");
    setSource(d.source ?? "");
    setPlateforme(d.plateforme ?? "");
    setReferenceExterne(d.referenceExterne ?? "");
    setCoutLead(d.coutLead != null ? String(d.coutLead).replace(".", ",") : "");
  }

  async function scanFile(f: File | null | undefined) {
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const res = await fetch("/api/ai/lead-scan", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Erreur d'analyse");
      applyData(j.data);
      toast.success("Lead lu — vérifie et crée");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
      if (cameraRef.current) cameraRef.current.value = "";
    }
  }

  async function scanTexte() {
    if (texte.trim().length < 10) { toast.error("Colle le texte d'abord."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/ai/lead-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: texte }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Erreur d'analyse");
      applyData(j.data);
      toast.success("Texte analysé — vérifie et crée");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function creer() {
    setSaving(true);
    try {
      const res = await createLeadFromScan({
        nom, telephone: telephone || null, courriel: courriel || null,
        adresse: adresse || null, ville: ville || null, codePostal: codePostal || null,
        projet: projet || null, texterMaintenant,
        source: source || null,
        details: {
          telephone2: telephone2 || null,
          description: description || null,
          budget: budget || null,
          echeancier: echeancier || null,
          typePropriete: typePropriete || null,
          statutClient: statutClient || null,
          disponibilite: disponibilite || null,
          plateforme: plateforme || null,
          referenceExterne: referenceExterne || null,
          coutLead: coutLead.trim() ? Number(coutLead.replace(/[^\d,.-]/g, "").replace(",", ".")) || null : null,
          autres: data?.autres ?? [],
        },
      });
      if (res.ok && res.leadId) {
        setLeadCree({ id: res.leadId, sms: res.sms });
        toast.success(res.sms ? `Lead créé — premier texto ${res.sms}` : "Lead créé");
      } else {
        toast.error(res.error ?? "Erreur");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserPlus className="h-4 w-4 text-primary" /> 1. La source du lead
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden"
              onChange={(e) => scanFile(e.target.files?.[0])} />
            <Button size="lg" disabled={busy} onClick={() => cameraRef.current?.click()} className="flex-1">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
              Photographier (note, carte…)
            </Button>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden"
              onChange={(e) => scanFile(e.target.files?.[0])} />
            <Button size="lg" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()} className="flex-1">
              <FileUp className="h-5 w-5" /> Photo / PDF
            </Button>
          </div>

          <div className="relative">
            <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-card px-2 text-muted-foreground">ou coller du texte</span>
            </div>
          </div>

          <textarea
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            rows={6}
            placeholder={"Collez ici un message Messenger, un courriel, une annonce…\n\nex. « Salut, je m'appelle Marc Gagnon 418-555-9876, j'aimerais un prix pour refaire mon entrée en pavé au 45 rue des Pins à Lévis »"}
            className="w-full rounded-md border border-input bg-background p-3 text-sm"
          />
          <Button variant="outline" disabled={busy || texte.trim().length < 10} onClick={scanTexte}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Analyser le texte
          </Button>
        </CardContent>
      </Card>

      <Card className={cn(!data && "opacity-60")}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquare className="h-4 w-4 text-primary" /> 2. Créer le lead{textosActifs ? ` — ${nomAssistant(operatrice)} prend le relais` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!data ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Scanne une source à gauche — les champs se rempliront ici.
            </p>
          ) : leadCree ? (
            <div className="space-y-3 rounded-md border border-success/40 bg-success/10 p-4">
              <p className="font-medium">✅ Lead créé{leadCree.sms ? ` — premier texto ${leadCree.sms}` : ""}</p>
              <p className="text-sm text-muted-foreground">
                {textosActifs
                  ? `${NomAssistant(operatrice)} gère la suite de la conversation automatiquement (qualification, RDV).`
                  : "Le suivi du lead se fait depuis sa fiche."}
              </p>
              <Button asChild variant="outline" size="sm">
                <Link href={`/leads/${leadCree.id}`}>Voir la fiche du lead →</Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label>Nom complet</Label>
                  <Input value={nom} onChange={(e) => setNom(e.target.value)} /></div>
                <div className="space-y-1"><Label>Téléphone (pour le texto)</Label>
                  <Input value={telephone} onChange={(e) => setTelephone(e.target.value)} /></div>
                <div className="space-y-1"><Label>Courriel</Label>
                  <Input value={courriel} onChange={(e) => setCourriel(e.target.value)} /></div>
                <div className="space-y-1"><Label>Ville</Label>
                  <Input value={ville} onChange={(e) => setVille(e.target.value)} /></div>
                <div className="space-y-1"><Label>Adresse</Label>
                  <Input value={adresse} onChange={(e) => setAdresse(e.target.value)} /></div>
                <div className="space-y-1"><Label>Code postal</Label>
                  <Input value={codePostal} onChange={(e) => setCodePostal(e.target.value)} /></div>
                <div className="space-y-1"><Label>Téléphone 2</Label>
                  <Input value={telephone2} onChange={(e) => setTelephone2(e.target.value)} /></div>
                <div className="space-y-1"><Label>Projet (titre court, utilisé dans le texto)</Label>
                  <Input value={projet} onChange={(e) => setProjet(e.target.value)} /></div>
                <div className="space-y-1 sm:col-span-2"><Label>Description des travaux</Label>
                  <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4}
                    className="w-full rounded-md border border-input bg-background p-2 text-sm" /></div>
                <div className="space-y-1"><Label>Budget du client</Label>
                  <Input value={budget} onChange={(e) => setBudget(e.target.value)} /></div>
                <div className="space-y-1"><Label>Échéancier</Label>
                  <Input value={echeancier} onChange={(e) => setEcheancier(e.target.value)} /></div>
                <div className="space-y-1"><Label>Type de propriété</Label>
                  <Input value={typePropriete} onChange={(e) => setTypePropriete(e.target.value)} /></div>
                <div className="space-y-1"><Label>Statut du client</Label>
                  <Input value={statutClient} onChange={(e) => setStatutClient(e.target.value)} placeholder="Propriétaire occupant…" /></div>
                <div className="space-y-1 sm:col-span-2"><Label>Meilleur moment pour appeler</Label>
                  <Input value={disponibilite} onChange={(e) => setDisponibilite(e.target.value)} /></div>
              </div>

              <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
                <p className="text-xs font-medium text-muted-foreground sm:col-span-2">Provenance</p>
                <div className="space-y-1"><Label>Source</Label>
                  <select value={source} onChange={(e) => setSource(e.target.value as LeadScanSource | "")}
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                    <option value="">Autre / inconnue</option>
                    {(["SOUMISSION_RENOVATION", "REFERENCE", "WEB", "EMAIL", "TELEPHONE", "RESEAU_SOCIAL", "PUBLICITE"] as const).map((k) => (
                      <option key={k} value={k}>{leadSourceLabel[k]}</option>
                    ))}
                  </select></div>
                <div className="space-y-1"><Label>Plateforme / référé par</Label>
                  <Input value={plateforme} onChange={(e) => setPlateforme(e.target.value)} /></div>
                <div className="space-y-1"><Label>N° de projet / référence</Label>
                  <Input value={referenceExterne} onChange={(e) => setReferenceExterne(e.target.value)} /></div>
                <div className="space-y-1"><Label>Coût du lead ($)</Label>
                  <Input value={coutLead} onChange={(e) => setCoutLead(e.target.value)} inputMode="decimal" /></div>
              </div>

              {data.autres.length > 0 && (
                <div className="rounded-md border p-3 text-sm">
                  <p className="mb-1 text-xs font-medium text-muted-foreground">Autres infos (ajoutées à la fiche)</p>
                  {data.autres.map((a, i) => (
                    <p key={i}><span className="text-muted-foreground">{a.label} :</span> {a.valeur}</p>
                  ))}
                </div>
              )}

              {textosActifs && <label className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm transition-colors hover:bg-muted/40">
                <input type="checkbox" checked={texterChoisi} onChange={(e) => setTexterMaintenant(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
                <span>
                  <span className="font-medium">{NomAssistant(operatrice)} le texte immédiatement</span>
                  <span className="block text-xs text-muted-foreground">
                    Premier message personnalisé selon le projet, puis elle qualifie et book le RDV.
                    En heures de silence (21 h-9 h), l&apos;envoi part à 9 h.
                  </span>
                </span>
              </label>}

              <Button onClick={creer} disabled={saving || !nom.trim()} size="lg" className="w-full">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                {saving ? "Création…" : texterMaintenant && telephone ? "Créer le lead + envoyer le texto" : "Créer le lead"}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
