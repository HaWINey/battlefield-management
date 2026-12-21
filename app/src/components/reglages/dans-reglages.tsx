"use client";
import { createContext, useContext } from "react";

/** Vrai à l'intérieur des Réglages (fenêtre ou pleine page) : le bandeau des pages s'y affiche en en-tête simple. */
const Contexte = createContext(false);
export const DansReglages = ({ children }: { children: React.ReactNode }) => <Contexte.Provider value>{children}</Contexte.Provider>;
export const useDansReglages = () => useContext(Contexte);
