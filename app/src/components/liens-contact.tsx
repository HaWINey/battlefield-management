import { cn } from "@/lib/utils";
import { BoutonCopier } from "@/components/bouton-copier";
import { telephoneAffiche } from "@/lib/telephone-affiche";

/** Lien Google Maps vers une adresse (ouvre l'appli Maps sur un téléphone). */
export function lienCarte(adresse: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(adresse)}`;
}

/** Adresse cliquable : ouvre Google Maps sur la place, dans un nouvel onglet. */
export function LienAdresse({ adresse, children, className }: { adresse: string; children?: React.ReactNode; className?: string }) {
  return (
    <a href={lienCarte(adresse)} target="_blank" rel="noreferrer" title="Ouvrir dans Google Maps" className={cn("text-primary hover:underline", className)}>
      {children ?? adresse}
    </a>
  );
}

/** Numéro cliquable : lance l'appel (téléphone, ou l'appli d'appel liée à l'ordinateur). */
export function LienTel({ tel, children, className, copier = true }: { tel: string; children?: React.ReactNode; className?: string; copier?: boolean }) {
  return (
    <span className="whitespace-nowrap">
      <a href={`tel:${tel.replace(/[^\d+]/g, "")}`} title="Appeler" className={cn("text-primary hover:underline", className)}>
        {children ?? telephoneAffiche(tel)}
      </a>
      {copier && <BoutonCopier texte={telephoneAffiche(tel)} quoi="Numéro" />}
    </span>
  );
}

/** Rédaction d'un courriel dans Gmail (compte Google ouvert dans le navigateur). */
export function lienGmail(courriel: string): string {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(courriel)}`;
}

/** Courriel cliquable : ouvre Gmail (nouvel onglet) avec le destinataire déjà rempli, + bouton copier. */
export function LienCourriel({ courriel, children, className, copier = true }: { courriel: string; children?: React.ReactNode; className?: string; copier?: boolean }) {
  return (
    <span className="break-all">
      <a href={lienGmail(courriel)} target="_blank" rel="noreferrer" title="Écrire dans Gmail" className={cn("text-primary hover:underline", className)}>
        {children ?? courriel}
      </a>
      {copier && <BoutonCopier texte={courriel} quoi="Courriel" />}
    </span>
  );
}
