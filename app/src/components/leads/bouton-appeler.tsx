"use client";

/**
 * L4-02 — Bouton « Appeler » : compose le numéro (lien tel:) et, au retour, ouvre la fenêtre « Résultat de l'appel ».
 *  - Au téléphone : le clic mémorise { leadId, debut } dans sessionStorage ; au retour sur l'onglet (visibilitychange,
 *    au moins 5 s plus tard), la fenêtre s'ouvre seule. Seule l'instance `ecoute` d'une page écoute ce retour (une
 *    seule fenêtre, même avec deux boutons sur la fiche).
 *  - Sur ordinateur : la fenêtre s'ouvre tout de suite (« Appel en cours… note le résultat quand tu raccroches »).
 * « Fermer sans noter » efface la mémoire : rien n'est enregistré.
 */
import { useEffect, useState } from "react";
import { Phone } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ResultatAppel, type LeadAppel } from "./resultat-appel";
import type { IssueAppel } from "@/lib/leads/appels";

const CLE = "crm:appel-en-cours";
/** Délai minimal entre le clic et le retour sur l'onglet avant d'ouvrir la fenêtre. */
const RETOUR_MIN_MS = 5_000;

function lireAppel(): { leadId: string; debut: number } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(CLE) ?? "null");
    return v && typeof v.leadId === "string" && typeof v.debut === "number" ? v : null;
  } catch {
    return null;
  }
}

function effacerAppel(): void {
  try {
    sessionStorage.removeItem(CLE);
  } catch {
    /* stockage refusé (navigation privée) : rien à effacer */
  }
}

function estTelephone(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
}

/** `onEnregistre` / `onFerme` (L4-07, file du jour) : résultat enregistré, puis fenêtre fermée. */
export function BoutonAppeler({ lead, ecoute = false, variant = "default", className, onEnregistre, onFerme }: {
  lead: LeadAppel; ecoute?: boolean; variant?: "default" | "outline"; className?: string; onEnregistre?: (issue: IssueAppel) => void; onFerme?: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    if (!ecoute) return;
    function verifier() {
      if (document.visibilityState !== "visible") return;
      const m = lireAppel();
      if (m && m.leadId === lead.id && Date.now() - m.debut >= RETOUR_MIN_MS) {
        setEnCours(false);
        setOuvert(true);
      }
    }
    verifier(); // page rechargée au retour de l'appel
    document.addEventListener("visibilitychange", verifier);
    return () => document.removeEventListener("visibilitychange", verifier);
  }, [ecoute, lead.id]);

  function auClic() {
    if (estTelephone()) {
      try {
        sessionStorage.setItem(CLE, JSON.stringify({ leadId: lead.id, debut: Date.now() }));
      } catch {
        /* stockage refusé : la fenêtre ne s'ouvrira pas seule */
      }
      return;
    }
    setEnCours(true);
    setOuvert(true);
  }

  return (
    <>
      <a
        href={`tel:${lead.telephone.replace(/[^\d+]/g, "")}`}
        onClick={auClic}
        className={cn(buttonVariants({ variant }), "h-12 gap-2 px-5 text-base", className)}
      >
        <Phone className="h-5 w-5" /> Appeler
      </a>
      <ResultatAppel
        lead={lead}
        ouvert={ouvert}
        enCours={enCours}
        onEnregistre={onEnregistre}
        onFermer={() => {
          effacerAppel();
          setOuvert(false);
          setEnCours(false);
          onFerme?.();
        }}
      />
    </>
  );
}
