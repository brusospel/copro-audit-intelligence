// La satisfaction réelle des copropriétaires, recueillie par enquête. Elle ne touche jamais à l'indice comptable.
import type { Avis } from "./modele.ts";
export const QUESTIONS_AVIS: [string, string][] = [["reactivite", "Le syndic répond vite"], ["clarte", "Ses explications sont claires"], ["travaux", "Les travaux sont bien suivis"], ["presence", "Il connaît l'immeuble"], ["prix", "Le service vaut son prix"]];
const moyenne = (l: number[]) => (l.length ? l.reduce((s, x) => s + x, 0) / l.length : null);
/** Moyennes sur 5, par question et au total ; null sans réponse. */
export function satisfaction(l: Avis[]) {
  const par = QUESTIONS_AVIS.map(([id, nom]) => ({ id, nom, note: moyenne(l.flatMap((a) => (a.notes[id] ? [a.notes[id]] : []))) }));
  return { nombre: l.length, note: moyenne(l.flatMap((a) => Object.values(a.notes).filter(Boolean))), par };
}
