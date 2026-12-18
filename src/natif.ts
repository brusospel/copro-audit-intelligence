// Pont vers Windows (Tauri). Dans un simple navigateur, en développement, les données vont dans localStorage et les pièces en mémoire.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

type Octets = Uint8Array<ArrayBuffer>;
interface Charge { contenu: string | null; avertissement: string | null }
export interface Action { date: string; texte: string }
const CLE = "copro-audit", memoire = new Map<string, Octets>(), actions: Action[] = [];

const base64 = (o: Octets) => new Promise<string>((ok, non) => {
  const l = new FileReader();
  l.onload = () => ok((l.result as string).split(",")[1] ?? "");
  l.onerror = () => non(new Error("Fichier illisible."));
  l.readAsDataURL(new Blob([o]));
});
const telecharger = (nom: string, o: Octets | string, type = "") => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([o], { type })); a.download = nom; a.click(); return nom; };

export const charger = (): Promise<Charge> => (isTauri() ? invoke("charger") : Promise.resolve({ contenu: localStorage.getItem(CLE), avertissement: null }));
// Les écritures passent l'une après l'autre, dans l'ordre.
let file: Promise<unknown> = Promise.resolve();
export function enregistrer(contenu: string, action?: string): Promise<void> {
  const suite = file.then(() => {
    if (isTauri()) return invoke<void>("enregistrer", { contenu, action });
    localStorage.setItem(CLE, contenu);
    if (action) actions.unshift({ date: new Date().toISOString().slice(0, 19).replace("T", " "), texte: action });
  });
  file = suite.catch(() => {});
  return suite;
}
export const journal = (): Promise<Action[]> => (isTauri() ? invoke("journal") : Promise.resolve([...actions]));

export const deposer = async (id: string, nom: string, o: Octets): Promise<void> => { if (isTauri()) await invoke("deposer_piece", { id, nom, octets: await base64(o) }); else memoire.set(id, o); };
export const lirePiece = async (id: string): Promise<Octets> => {
  if (isTauri()) return new Uint8Array(await invoke<ArrayBuffer>("lire_piece", { id }));
  const o = memoire.get(id);
  if (!o) throw new Error("Ce document n'est plus en mémoire.");
  return o.slice();
};
export const ouvrirPiece = (id: string): Promise<void> => (isTauri() ? invoke("ouvrir_piece", { id }) : Promise.resolve());
export const purger = (garder: string[]): Promise<unknown> => (isTauri() ? invoke("purger_pieces", { garder }) : Promise.resolve());

const nomSur = (n: string) => n.replace(/[\\/:*?"<>|]/g, " ");
export const exporter = async (nom: string, extension: string, o: Octets): Promise<string | null> => (isTauri() ? invoke("exporter", { nom: nomSur(nom), extension, octets: await base64(o) }) : telecharger(nom, o));
export const exporterPdf = async (nom: string, html: string): Promise<string | null> => (isTauri() ? invoke("exporter_pdf", { nom: nomSur(nom), html }) : telecharger(nom.replace(/pdf$/, "html"), html, "text/html"));
export const sauvegarder = async (nom: string): Promise<string | null> => (isTauri() ? invoke("sauvegarder", { nom: nomSur(nom) }) : telecharger(nom, localStorage.getItem(CLE) ?? ""));
export const restaurer = (): Promise<string | null> => (isTauri() ? invoke("restaurer") : Promise.resolve(null));
export const ouvrirSite = (adresse: string): Promise<void> => (isTauri() ? invoke("ouvrir_site", { adresse }) : Promise.resolve(void window.open(adresse)));
export const themeFenetre = (t: "auto" | "clair" | "sombre"): Promise<void> => (isTauri() ? getCurrentWindow().setTheme(t === "auto" ? null : t === "clair" ? "light" : "dark") : Promise.resolve());
