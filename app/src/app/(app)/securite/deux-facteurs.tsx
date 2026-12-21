"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOutAction } from "@/lib/actions/auth";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { commencer2fa, confirmer2fa, regenererCodes } from "./actions";

function CodesSecours({ codes }: { codes: string[] }) {
  return (
    <div className="space-y-2 rounded-md border p-4">
      <p className="text-sm font-medium">Codes de secours — notez-les maintenant (ils ne seront plus affichés). Chacun sert une seule fois.</p>
      <pre className="grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <span key={c}>{c}</span>)}</pre>
    </div>
  );
}

export function Activation2fa() {
  const [pending, start] = useTransition();
  const [qr, setQr] = useState<{ secret: string; qrSvg: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);

  if (codes) {
    return (
      <div className="space-y-4">
        <CodesSecours codes={codes} />
        <form action={signOutAction}><Button type="submit">J&apos;ai noté mes codes — me reconnecter</Button></form>
      </div>
    );
  }
  if (!qr) {
    return (
      <Button disabled={pending} onClick={() => start(async () => {
        const r = await commencer2fa();
        if (r.ok) setQr({ secret: r.secret, qrSvg: r.qrSvg }); else toast.error((r as { error?: string }).error ?? "Erreur");
      })}>Activer la validation en deux étapes</Button>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm">1. Balayez ce code avec votre application d&apos;authentification (Google Authenticator, 1Password, Authy…).</p>
      <div className="w-48 rounded-md border bg-white p-2" dangerouslySetInnerHTML={{ __html: qr.qrSvg }} />
      <p className="text-sm text-muted-foreground">Ou entrez la clé à la main : <span className="font-mono">{qr.secret}</span></p>
      <form className="flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => {
        const r = await confirmer2fa(code);
        if (r.ok) setCodes(r.codes); else toast.error(r.error ?? "Erreur");
      }); }}>
        <Input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" placeholder="Code à 6 chiffres" required />
        <Button type="submit" disabled={pending}>Confirmer</Button>
      </form>
    </div>
  );
}

export function Regeneration() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return <CodesSecours codes={codes} />;
  return (
    <form className="flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await regenererCodes(code);
      // Rafraîchit la page en place (/securite ou l'onglet /reglages/compte) : le nombre de codes restants suit.
      if (r.ok) { setCodes(r.codes); router.refresh(); } else toast.error(r.error ?? "Erreur");
    }); }}>
      <Input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" placeholder="Code actuel" required />
      <Button type="submit" variant="outline" disabled={pending}>Nouveaux codes de secours</Button>
    </form>
  );
}
