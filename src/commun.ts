// Ce que chaque page reçoit, et la navigation entre elles.
import { aTraiter, type Bilan, type Constat, type Famille } from "./controles.ts";
import type { Certitude } from "./confiance.ts";
import type { Critere } from "./indice.ts";
import type { Dossier, Exercice } from "./modele.ts";

export type Page = "accueil" | "documents" | "anomalies" | "factures" | "banque" | "postes" | "fournisseurs" | "coproprietaires" | "annees" | "comparaison" | "indice" | "controles" | "avis" | "rapport" | "droit" | "reglages";
/** Ce qu'une page doit montrer en s'ouvrant. code : un seul contrôle, avec ses anomalies classées ou non. */
export interface Cible { constat?: string; code?: string; famille?: Famille; critere?: Critere; certitude?: Certitude; groupe?: "doubles" | "suspectes"; poste?: string; fournisseur?: string; article?: string; attente?: boolean; q?: string }
export interface Commun {
  b: Bilan; ex: Exercice; dossier: Dossier;
  modifier: (p: Partial<Exercice>, message?: string) => void;
  /** Change le dossier entier ; l'exercice ouvert peut changer avec lui. */
  modifierDossier: (f: (d: Dossier) => Dossier, message?: string, exerciceId?: string) => void;
  aller: (p: Page, c?: Cible) => void;
}
export const ouvertes = (ex: Exercice, l: Constat[]) => l.filter((k) => k.gravite !== "info" && aTraiter(ex, k));
export const SUSPECTES = new Set(["C21", "C06", "P05", "V01", "V02", "V03", "V05"]);
export const initiales = (nom: string) => nom.split(/[\s-]+/).filter((m) => /^[\p{L}\d]/u.test(m)).slice(0, 2).map((m) => m[0].toUpperCase()).join("");
