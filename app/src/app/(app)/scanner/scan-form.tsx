"use client";

/**
 * Onglet « Reçus et factures » du scanner (refonte du 2026-12-17) : dépôt de plusieurs reçus, file lue en
 * arrière-plan, validation reçu par reçu ou « Valider les N sûrs ». Tout le travail est dans file-recus.tsx ;
 * ce composant garde le nom importé par la page.
 */
import type { OptionsScan } from "@/lib/scan/formulaire";
import type { RecuScanVue } from "@/lib/scan/types";
import { FileRecus } from "./file-recus";

export function ScanForm({ fileInitiale, options, aujourdhui }: { fileInitiale: RecuScanVue[]; options: OptionsScan; aujourdhui: string }) {
  return <FileRecus fileInitiale={fileInitiale} options={options} aujourdhui={aujourdhui} />;
}
