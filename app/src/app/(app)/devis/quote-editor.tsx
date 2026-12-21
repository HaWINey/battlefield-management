"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import type { QuoteStatus } from "@prisma/client";
import { createQuote, updateQuote, type QuoteLineInput } from "./actions";
import { computeTotals, lineMontant } from "@/lib/taxes";
import { quoteStatusLabel } from "@/lib/labels";
import { formatCAD, toDateInputValue } from "@/lib/utils";
import type { SelectOption } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

interface InitialQuote {
  id: string;
  clientId: string | null;
  leadId: string | null;
  projectId: string | null;
  status: QuoteStatus;
  dateValidite: string | null;
  notes: string | null;
  lines: QuoteLineInput[];
  /** Noms des liens existants, pour afficher celui que le formulaire conserve sans le montrer. */
  leadTitre?: string | null;
  clientNom?: string | null;
}

interface Props {
  clients: SelectOption[];
  leads: SelectOption[];
  projects: SelectOption[];
  initial?: InitialQuote;
  defaultClientId?: string;
  defaultLeadId?: string;
  defaultProjectId?: string;
}

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

function initialRecipient(initial?: InitialQuote, defaultClientId?: string, defaultLeadId?: string): string {
  if (initial?.clientId) return `c:${initial.clientId}`;
  if (initial?.leadId) return `l:${initial.leadId}`;
  if (defaultClientId) return `c:${defaultClientId}`;
  if (defaultLeadId) return `l:${defaultLeadId}`;
  return "";
}

export function QuoteEditor({
  clients,
  leads,
  projects,
  initial,
  defaultClientId,
  defaultLeadId,
  defaultProjectId,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [recipient, setRecipient] = useState(initialRecipient(initial, defaultClientId, defaultLeadId));
  const [projectId, setProjectId] = useState(initial?.projectId ?? defaultProjectId ?? "");
  const [status, setStatus] = useState<QuoteStatus>(initial?.status ?? "BROUILLON");
  const [dateValidite, setDateValidite] = useState(
    initial?.dateValidite ? toDateInputValue(initial.dateValidite) : "",
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [lines, setLines] = useState<QuoteLineInput[]>(
    initial?.lines.length ? initial.lines : [{ description: "", quantite: 1, prixUnitaire: 0 }],
  );

  const totals = computeTotals(lines);

  function updateLine(i: number, patch: Partial<QuoteLineInput>) {
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  function addLine() {
    setLines((prev) => [...prev, { description: "", quantite: 1, prixUnitaire: 0 }]);
  }
  function removeLine(i: number) {
    setLines((prev) => prev.filter((_, idx) => idx !== i));
  }

  function submit() {
    setError(null);
    if (!recipient) {
      setError("Choisissez un client ou un lead");
      return;
    }
    const clientId = recipient.startsWith("c:") ? recipient.slice(2) : null;
    const leadId = recipient.startsWith("l:") ? recipient.slice(2) : null;
    const payload = {
      clientId,
      leadId,
      projectId: projectId || null,
      status,
      dateValidite: dateValidite || null,
      notes: notes || null,
      lines,
    };
    startTransition(async () => {
      const res = initial ? await updateQuote(initial.id, payload) : await createQuote(payload);
      if (res.ok && res.id) {
        toast.success(initial ? "Devis mis à jour" : "Devis créé");
        router.push(`/devis/${res.id}`);
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Destinataire *</Label>
            <ListeCherchable
              value={recipient}
              onChange={setRecipient}
              vide="— Sélectionner —"
              options={[
                ...clients.map((c) => ({ valeur: `c:${c.id}`, libelle: c.label, detail: "Client", recherche: c.recherche })),
                ...leads.map((l) => ({ valeur: `l:${l.id}`, libelle: l.label, detail: "Lead (soumission avant conversion)" })),
              ]}
            />
            {initial && recipient.startsWith("c:") && initial.leadId && (
              <p className="text-xs text-muted-foreground">
                Aussi lié au lead « {initial.leadTitre ?? "—"} » : ce lien est conservé.
              </p>
            )}
            {initial && recipient.startsWith("l:") && initial.clientId && (
              <p className="text-xs text-muted-foreground">
                Aussi lié au client « {initial.clientNom ?? "—"} » : ce lien est conservé.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label>Projet (optionnel)</Label>
            <ListeCherchable value={projectId} onChange={setProjectId} vide="—" options={projects.map((p) => ({ valeur: p.id, libelle: p.label }))} />
          </div>
          <div className="space-y-2">
            <Label>Statut</Label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as QuoteStatus)}
              className={selectCls}
            >
              {Object.entries(quoteStatusLabel).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label>Date de validité</Label>
            <Input type="date" value={dateValidite} onChange={(e) => setDateValidite(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="space-y-2">
            <div className="hidden grid-cols-12 gap-2 px-1 text-xs font-medium text-muted-foreground sm:grid">
              <span className="col-span-6">Description</span>
              <span className="col-span-2 text-right">Qté</span>
              <span className="col-span-2 text-right">Prix unitaire</span>
              <span className="col-span-2 text-right">Montant</span>
            </div>
            {lines.map((line, i) => (
              <div key={i} className="grid grid-cols-12 items-center gap-2">
                <Input
                  className="col-span-12 sm:col-span-6"
                  placeholder="Description"
                  value={line.description}
                  onChange={(e) => updateLine(i, { description: e.target.value })}
                />
                <Input
                  className="col-span-4 sm:col-span-2 text-right"
                  type="number"
                  step="0.01"
                  value={line.quantite}
                  onChange={(e) => updateLine(i, { quantite: parseFloat(e.target.value) || 0 })}
                />
                <Input
                  className="col-span-4 sm:col-span-2 text-right"
                  type="number"
                  step="0.01"
                  value={line.prixUnitaire}
                  onChange={(e) => updateLine(i, { prixUnitaire: parseFloat(e.target.value) || 0 })}
                />
                <div className="col-span-3 text-right text-sm sm:col-span-2">
                  {formatCAD(lineMontant(line))}
                </div>
                <button
                  type="button"
                  onClick={() => removeLine(i)}
                  className="col-span-1 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={addLine}>
            <Plus className="h-4 w-4" /> Ajouter une ligne
          </Button>

          <div className="mt-6 ml-auto max-w-xs space-y-1 text-sm">
            <Row label="Sous-total" value={totals.sousTotal} />
            <Row label="TPS (5%)" value={totals.tps} />
            <Row label="TVQ (9,975%)" value={totals.tvq} />
            <div className="flex justify-between border-t pt-1 text-base font-semibold">
              <span>Total</span>
              <span>{formatCAD(totals.total)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 pt-6">
          <Label>Notes</Label>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
        </CardContent>
      </Card>

      {error && <p className="text-sm font-medium text-destructive">{error}</p>}

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => router.back()}>
          Annuler
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Enregistrement…" : "Enregistrer le devis"}
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-muted-foreground">
      <span>{label}</span>
      <span>{formatCAD(value)}</span>
    </div>
  );
}
