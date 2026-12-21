"use client";

import React from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionMotDePasse } from "@/components/postiz/action-mot-de-passe";
import { nouveauMotDePassePostizAction } from "./actions";

const date = (iso: string) => new Date(iso).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" });

/**
 * Carte Postiz des Réglages (lot I2) : état de l'espace créé par la plateforme, « Ouvrir Postiz », « Nouveau mot de
 * passe Postiz » (affiché une fois), rappel : les réseaux se connectent DANS Postiz, et avertissement honnête sur
 * l'approbation des applications Meta / TikTok / LinkedIn. Aucun secret reçu ici (seulement courriel et dates).
 */
export function EspacePostiz({ espace, urlPublique, configuree, disponible }: {
  espace: { courriel: string; creeLe: string; compteExistant: boolean; motDePasseReinitialiseLe?: string | null } | null;
  urlPublique: string;
  configuree: boolean;
  disponible: boolean;
}) {
  return (
    <div className="space-y-3 text-sm" data-espace-postiz={espace ? "cree" : configuree ? "manuel" : "aucun"}>
      {espace ? (
        <div className="space-y-1">
          <p>
            Votre espace Postiz a été créé le {date(espace.creeLe)}. Connexion avec <span className="font-mono">{espace.courriel}</span>.
          </p>
          {espace.motDePasseReinitialiseLe && <p className="text-xs text-muted-foreground">Dernier nouveau mot de passe : {date(espace.motDePasseReinitialiseLe)}.</p>}
        </div>
      ) : configuree ? (
        <p className="text-muted-foreground">Postiz configuré à la main (ci-dessous).</p>
      ) : (
        <p className="text-muted-foreground">Aucun espace Postiz pour l&apos;instant : demandez sa création au soutien de la plateforme, ou saisissez une configuration ci-dessous.</p>
      )}
      {(espace || configuree) && (
        <div className="flex flex-wrap items-start gap-2">
          <Button asChild size="sm" variant="outline">
            <a href={urlPublique} target="_blank" rel="noopener noreferrer">
              Ouvrir Postiz <ExternalLink className="ml-1 h-3.5 w-3.5" aria-hidden />
            </a>
          </Button>
          {espace && !espace.compteExistant && disponible && (
            <ActionMotDePasse
              action={() => nouveauMotDePassePostizAction()}
              bouton="Nouveau mot de passe Postiz"
              variante="secondary"
              confirmer="Créer un nouveau mot de passe Postiz ? L'ancien ne fonctionnera plus."
            />
          )}
        </div>
      )}
      {espace?.compteExistant && (
        <p className="text-xs text-muted-foreground">Ce courriel avait déjà un compte Postiz : utilisez son mot de passe habituel (ou « Mot de passe oublié » dans Postiz).</p>
      )}
      <p className="text-xs text-muted-foreground">
        Vos pages et comptes (Facebook, Instagram, TikTok, LinkedIn) se connectent DANS Postiz : ouvrez Postiz, puis « Ajouter un canal ».
      </p>
      <p className="rounded-md border border-warning-bord bg-warning-doux px-3 py-2 text-xs text-warning" data-avertissement-approbation="">
        Important : tant que les applications Meta, TikTok et LinkedIn de la plateforme ne sont pas approuvées par chaque
        réseau, seuls les comptes ajoutés comme testeurs de ces applications peuvent se connecter. Écrivez au soutien pour
        faire ajouter vos comptes.
      </p>
    </div>
  );
}
