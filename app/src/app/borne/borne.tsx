"use client";

/**
 * L5-08 — écran de la tablette de pointage (/borne). Non appairée : saisie du code d'appairage donné par le bureau.
 * Appairée : prénoms des employés → « Entrée » ou « Sortie » (explicite) → NIP → résultat. Le NIP n'est jamais gardé
 * (effacé après chaque essai) ; l'idClient est gardé pendant les réessais : une réponse perdue puis « Réessayer » ne
 * pointe jamais deux fois ni à l'envers. Aucune donnée autre que les prénoms n'arrive sur la tablette.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Delete, Loader2, LogIn, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { nouvelIdClient } from "@/lib/hors-ligne/terrain";
import { avecDelai, heureQuebec, messageEchec } from "@/components/timeclock/pointage-client";
import { cn } from "@/lib/utils";

interface Employe {
  id: string;
  prenom: string;
}
type Type = "ENTREE" | "SORTIE";
type Etat =
  | { ecran: "chargement" }
  | { ecran: "code"; message: string | null }
  | { ecran: "liste"; appareil: string; employes: Employe[] }
  | { ecran: "erreur"; message: string };

async function lire(res: Response): Promise<Record<string, unknown>> {
  return ((await res.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
}

export function Borne() {
  const [etat, setEtat] = useState<Etat>({ ecran: "chargement" });

  const charger = useCallback(async (message: string | null = null) => {
    try {
      const res = await avecDelai(fetch("/api/kiosque/employes", { credentials: "same-origin", cache: "no-store" }));
      const d = await lire(res);
      if (res.ok) {
        setEtat({ ecran: "liste", appareil: String(d.appareil ?? ""), employes: Array.isArray(d.employes) ? (d.employes as Employe[]) : [] });
      } else if (res.status === 401) {
        setEtat({ ecran: "code", message: message ?? (d.raison === "revoque" ? String(d.error) : null) });
      } else {
        setEtat({ ecran: "erreur", message: typeof d.error === "string" ? d.error : "Pointage indisponible." });
      }
    } catch (e) {
      setEtat({ ecran: "erreur", message: messageEchec(e, navigator.onLine) });
    }
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

  if (etat.ecran === "chargement") {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (etat.ecran === "erreur") {
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 py-10 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-warning" />
          <p className="text-lg font-semibold">{etat.message}</p>
          <Button onClick={() => void charger()}>Réessayer</Button>
        </CardContent>
      </Card>
    );
  }
  if (etat.ecran === "code") return <Appairage message={etat.message} apres={() => void charger()} />;
  return <Pointage appareil={etat.appareil} employes={etat.employes} revoque={(m) => setEtat({ ecran: "code", message: m })} />;
}

function Appairage({ message, apres }: { message: string | null; apres: () => void }) {
  const [code, setCode] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function appairer(e: FormEvent) {
    e.preventDefault();
    if (occupe) return;
    setOccupe(true);
    setErreur(null);
    try {
      const res = await avecDelai(
        fetch("/api/kiosque/appairer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), credentials: "same-origin" }),
      );
      const d = await lire(res);
      if (res.ok) apres();
      else setErreur(typeof d.error === "string" ? d.error : "Code refusé.");
    } catch (er) {
      setErreur(messageEchec(er, navigator.onLine));
    } finally {
      setOccupe(false);
    }
  }

  return (
    <Card className="mx-auto max-w-md">
      <CardContent className="space-y-4 py-8">
        <h1 className="text-center text-2xl font-bold">Tablette de pointage</h1>
        {message && (
          <p role="alert" className="rounded-md border border-destructive bg-destructive/10 p-3 text-center font-semibold text-destructive">
            {message}
          </p>
        )}
        <p className="text-center text-muted-foreground">
          Entrez le code d&apos;appairage affiché au bureau (Équipe → Kiosques). Le code sert une seule fois et expire après 10 minutes.
        </p>
        <form onSubmit={appairer} className="space-y-3">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABCD-EFGH"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={12}
            className="h-14 text-center font-mono text-2xl tracking-widest"
            aria-label="Code d'appairage"
          />
          {erreur && <p role="alert" className="text-center font-semibold text-destructive">{erreur}</p>}
          <Button type="submit" size="lg" className="h-14 w-full text-lg" disabled={occupe || code.replace(/[\s-]/g, "").length !== 8}>
            {occupe ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            Appairer cette tablette
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Pointage({ appareil, employes, revoque }: { appareil: string; employes: Employe[]; revoque: (message: string) => void }) {
  const [employe, setEmploye] = useState<Employe | null>(null);
  const [type, setType] = useState<Type | null>(null);
  const [nip, setNip] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<{ type: Type; prenom: string; heure: string } | null>(null);
  /** Verrou synchrone : un double toucher n'envoie jamais deux pointages. */
  const enCours = useRef(false);
  /** Clé d'idempotence du pointage en cours : gardée pendant les réessais, nouvelle pour chaque pointage. */
  const idClient = useRef<string | null>(null);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);

  const recommencer = useCallback(() => {
    if (minuterie.current) clearTimeout(minuterie.current);
    setEmploye(null);
    setType(null);
    setNip("");
    setErreur(null);
    setFait(null);
    idClient.current = null;
  }, []);

  useEffect(() => () => {
    if (minuterie.current) clearTimeout(minuterie.current);
  }, []);

  async function envoyer() {
    if (!employe || !type || nip.length < 4 || enCours.current) return;
    enCours.current = true;
    setOccupe(true);
    setErreur(null);
    idClient.current ??= nouvelIdClient();
    const demandeA = heureQuebec(new Date());
    try {
      const res = await avecDelai(
        fetch("/api/kiosque/pointage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resourceId: employe.id, nip, type, idClient: idClient.current }),
          credentials: "same-origin",
        }),
      );
      const d = await lire(res);
      if (res.status === 401) {
        revoque(typeof d.error === "string" ? d.error : "Cet appareil n'est plus appairé.");
        return;
      }
      if (d.ok === true) {
        setFait({ type, prenom: String(d.prenom ?? employe.prenom), heure: typeof d.heure === "string" ? heureQuebec(new Date(d.heure)) : demandeA });
        setNip("");
        minuterie.current = setTimeout(recommencer, 4000);
      } else {
        // Refus du serveur (NIP, état, essais) : nouveau pointage au prochain essai, NIP effacé.
        idClient.current = null;
        setNip("");
        setErreur(typeof d.error === "string" ? d.error : "Pointage refusé.");
      }
    } catch (e) {
      // Réseau coupé : même idClient au réessai (le serveur reconnaît un pointage déjà reçu) ; le NIP reste.
      setErreur(`${messageEchec(e, navigator.onLine)} (demandé à ${demandeA})`);
    } finally {
      enCours.current = false;
      setOccupe(false);
    }
  }

  if (fait) {
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
          <CheckCircle2 className="h-16 w-16 text-success" />
          <p className="text-2xl font-bold">
            {fait.type === "ENTREE" ? "Bonjour" : "Au revoir"} {fait.prenom} !
          </p>
          <p className="text-lg text-muted-foreground">
            {fait.type === "ENTREE" ? "Entrée" : "Sortie"} enregistrée à {fait.heure}.
          </p>
          <Button variant="outline" size="lg" onClick={recommencer}>
            Suivant
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (employe && !type) {
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 pt-6">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={recommencer} aria-label="Retour">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <span className="text-xl font-semibold">{employe.prenom}</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" className="h-28 flex-col gap-2 text-xl" onClick={() => setType("ENTREE")}>
              <LogIn className="h-8 w-8" /> Entrée
            </Button>
            <Button size="lg" variant="outline" className="h-28 flex-col gap-2 text-xl" onClick={() => setType("SORTIE")}>
              <LogOut className="h-8 w-8" /> Sortie
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (employe && type) {
    const chiffre = (c: string) => {
      setErreur(null);
      setNip((n) => (n.length < 8 ? n + c : n));
    };
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 pt-6">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => { setType(null); setNip(""); setErreur(null); idClient.current = null; }} aria-label="Retour">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <span className="text-xl font-semibold">
              {employe.prenom} · {type === "ENTREE" ? "Entrée" : "Sortie"}
            </span>
          </div>
          <div className="flex justify-center gap-2 py-2" aria-label={`${nip.length} chiffres tapés`}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span key={i} className={cn("h-4 w-4 rounded-full border-2", i < nip.length ? "border-primary bg-primary" : "border-muted-foreground/40")} />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((c) => (
              <Button key={c} variant="outline" className="h-16 text-2xl" onClick={() => chiffre(c)}>
                {c}
              </Button>
            ))}
            <span />
            <Button variant="outline" className="h-16 text-2xl" onClick={() => chiffre("0")}>
              0
            </Button>
            <Button variant="outline" className="h-16" onClick={() => setNip((n) => n.slice(0, -1))} aria-label="Effacer">
              <Delete className="h-6 w-6" />
            </Button>
          </div>
          {erreur && (
            <p role="alert" className="flex items-start justify-center gap-2 rounded-md border border-destructive bg-destructive/10 p-3 text-center text-base font-semibold text-destructive">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /> {erreur}
            </p>
          )}
          <Button size="lg" className="h-14 w-full text-lg" onClick={envoyer} disabled={occupe || nip.length < 4}>
            {occupe ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {erreur && nip.length >= 4 ? "Réessayer" : type === "ENTREE" ? "Pointer l'entrée" : "Pointer la sortie"}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="text-center">
        <h1 className="text-2xl font-bold">Pointage</h1>
        <p className="text-muted-foreground">{appareil} · touchez votre prénom</p>
      </div>
      {employes.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground">Aucun employé avec NIP : le bureau doit en ajouter (Équipe → Employés).</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {employes.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => setEmploye(e)}
              className="flex h-24 items-center justify-center rounded-lg border bg-card p-3 text-center text-xl font-medium shadow-sm transition-colors hover:bg-muted"
            >
              {e.prenom}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
