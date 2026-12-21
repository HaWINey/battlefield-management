import Link from "next/link";
import { cn } from "@/lib/utils";
import { ChiffreAnime, type FormatChiffre } from "./chiffre-anime";

export interface Stat {
  label: string;
  valeur: number;
  format?: FormatChiffre;
  icone?: React.ReactNode;
  /** Petite ligne sous le chiffre (« dont 3 cette semaine »). */
  detail?: React.ReactNode;
  href?: string;
  /** Met la tuile en rouge (retards, impayés…). */
  alerte?: boolean;
  /** Met le chiffre en vert. */
  positif?: boolean;
  /** L7-02 : texte affiché à la place du chiffre animé (« 2 / 3 », « — (dépense inconnue) »). */
  texte?: string;
  /** L7-02 : info-bulle de la tuile (définition du chiffre). */
  aide?: string;
}

/** Tuile « HUD » du poste de commande (à mettre dans un Bandeau ; suit le thème). L11-11 : petits textes en encre ≥ /70
 *  (contraste AA vérifié par lib/marque/theme.test.ts) ; alerte aux couleurs du jeton « destructive » (plus de rose codé en dur). */
export function TuileStat({ label, valeur, format, icone, detail, href, alerte, positif, texte, aide }: Stat) {
  const contenu = (
    <>
      <div className="flex items-center gap-2 text-2xs font-medium uppercase tracking-[0.15em] text-encre/70">
        {icone && (
          <span className={cn("transition-transform group-hover:scale-110 [&_svg]:h-4 [&_svg]:w-4", alerte ? "text-destructive" : "text-primary")}>
            {icone}
          </span>
        )}
        <span className="truncate">{label}</span>
      </div>
      <p
        className={cn(
          "mt-1.5 font-mono text-2xl font-bold tabular-nums sm:text-3xl",
          alerte ? "text-destructive" : positif ? "text-success" : "text-encre",
        )}
      >
        {texte ?? <ChiffreAnime valeur={valeur} format={format} />}
      </p>
      {detail && <p className="mt-0.5 truncate text-xs text-encre/70">{detail}</p>}
    </>
  );
  const classes = cn(
    "group block rounded-xl border border-encre/10 bg-encre/[0.03] p-3.5 transition-all sm:p-4",
    href && "hover:-translate-y-0.5 hover:border-primary/50 hover:bg-encre/[0.06] hover:shadow-[0_0_24px_-8px_rgb(var(--marque-lueur)/0.6)]",
    alerte && "border-destructive/50 bg-destructive/[0.08]",
  );
  return href ? (
    <Link href={href} className={classes} title={aide}>
      {contenu}
    </Link>
  ) : (
    <div className={classes} title={aide}>{contenu}</div>
  );
}
