"use client";

import { useEffect, useRef } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { authenticate, connexionFournisseur, type LoginState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending ? "Connexion…" : "Se connecter"}
    </Button>
  );
}

/** Bouton d'un fournisseur d'identité (Google, Microsoft, Apple) : départ par l'action serveur. */
function BoutonFournisseur({ cle, libelle, callbackUrl }: { cle: string; libelle: string; callbackUrl?: string }) {
  return (
    <form action={connexionFournisseur}>
      <input type="hidden" name="fournisseur" value={cle} />
      {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
      <Button type="submit" variant="outline" className="w-full" data-fournisseur={cle}>
        Continuer avec {libelle}
      </Button>
    </form>
  );
}

export function LoginForm({
  callbackUrl,
  avis,
  fournisseurs = [],
  externe,
  lienInscription,
}: {
  callbackUrl?: string;
  avis?: string;
  /** Fournisseurs d'identité actifs ET configurés (aucun par défaut : rendu d'avant). */
  fournisseurs?: { cle: string; libelle: string }[];
  /** Retour d'un fournisseur : preuve en témoin ; `code` = 2FA active, champ du code d'emblée, sinon envoi automatique. */
  externe?: { courriel: string; fournisseur: string; code: boolean };
  /** Courriel inconnu : lien vers l'inscription d'une entreprise (liste d'attente de la page d'accueil). */
  lienInscription?: boolean;
}) {
  // avis : session coupée (entreprise suspendue ou fermée, module 13 R15/R17) ; absent = rendu d'avant.
  const [state, formAction] = useFormState<LoginState, FormData>(
    authenticate,
    externe
      ? { externe: true, courriel: externe.courriel, demanderCode: externe.code, info: externe.code ? "Entrez le code à 6 chiffres de votre application d'authentification, ou un de vos codes de secours." : undefined }
      : avis ? { error: avis } : {},
  );
  const formulaire = useRef<HTMLFormElement>(null);
  const envoye = useRef(false);
  // Retour du fournisseur sans 2FA active : la preuve est envoyée tout de suite (mêmes contrôles que le mot de passe).
  useEffect(() => {
    if (externe && !externe.code && !envoye.current) {
      envoye.current = true;
      formulaire.current?.requestSubmit();
    }
  }, [externe]);

  return (
    <Card className="w-full max-w-sm animate-scale-in shadow-xl">
      <CardHeader className="space-y-2 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-marque-fonce text-base font-bold text-primary-foreground shadow-[0_0_24px_hsl(var(--primary)/0.4)]">
          BM
        </div>
        <CardTitle className="text-xl">Battlefield Management</CardTitle>
        <CardDescription>Connectez-vous à votre espace de gestion</CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formulaire} action={formAction} className="space-y-4">
          {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
          {state.externe && <input type="hidden" name="externe" value="1" />}
          {state.externe && !state.demanderCode && externe && (
            <p className="text-sm text-muted-foreground">
              Connexion avec {externe.fournisseur} de <span className="font-medium text-foreground">{state.courriel}</span>…
            </p>
          )}
          {/* Étape du code : courriel et mot de passe restent dans le formulaire (renvoyés avec le code), masqués. */}
          {state.demanderCode && (
            <p className="text-sm text-muted-foreground">
              Connexion de <span className="font-medium text-foreground">{state.courriel}</span> ·{" "}
              <a href="/login" className="underline">changer</a>
            </p>
          )}
          <div className={state.demanderCode || state.externe ? "hidden" : "space-y-2"}>
            <Label htmlFor="email">Courriel</Label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder="vous@exemple.com"
              autoComplete="username"
              required={!state.externe}
            />
          </div>
          <div className={state.demanderCode || state.externe ? "hidden" : "space-y-2"}>
            <Label htmlFor="password">Mot de passe</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required={!state.externe}
            />
          </div>
          {state.demanderCode && (
            <div className="space-y-2">
              <Label htmlFor="code">Code de vérification</Label>
              <Input id="code" name="code" inputMode="text" autoComplete="one-time-code" placeholder="123456 ou code de secours" autoFocus required />
            </div>
          )}
          {state.info && !state.error && <p className="text-sm text-muted-foreground">{state.info}</p>}
          {state.error && (
            <p className="text-sm font-medium text-destructive">{state.error}</p>
          )}
          {lienInscription && state.error && (
            <p className="text-sm">
              <a href="/" className="underline">Inscrire mon entreprise</a>
            </p>
          )}
          <SubmitButton />
        </form>
        {fournisseurs.length > 0 && !state.externe && (
          <div className="mt-4 space-y-2" data-fournisseurs>
            <p className="text-center text-xs text-muted-foreground">ou</p>
            {fournisseurs.map((f) => (
              <BoutonFournisseur key={f.cle} cle={f.cle} libelle={f.libelle} callbackUrl={callbackUrl} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
