// Formulaire « erreur de lecture » : recopier ce qui est vraiment écrit sur le document.
import { useContext, useState } from "react";
import { date, euros } from "./format.ts";
import { lireMontant } from "./lecture.ts";
import { estMouvement, type Ligne } from "./lectures.ts";
import type { Ecriture, Mouvement } from "./modele.ts";
import { normaliserCompte } from "./plan.ts";
import { Dialogue, G, Icone, Voir } from "./ui.tsx";

const ecrire = (c: number) => (c ? (c / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2 }) : "");
export function FormLecture({ l, fermer, rectifier, retablir }: { l: Ligne; fermer: () => void; rectifier: (champs: Partial<Ecriture> | Partial<Mouvement>) => void; retablir: () => void }) {
  const voir = useContext(Voir), m = estMouvement(l), e = m ? undefined : l;
  const [jour, setJour] = useState(l.date), [libelle, setLibelle] = useState(l.libelle), [compte, setCompte] = useState(e?.compte ?? ""), [piece, setPiece] = useState(e?.piece ?? "");
  const [un, setUn] = useState(ecrire(m ? l.montant : e!.debit)), [deux, setDeux] = useState(ecrire(e?.credit ?? 0));
  const lire = (s: string) => (s.trim() ? lireMontant(s) : 0), a = lire(un), b = lire(deux), n = normaliserCompte(compte), faux = a === null || b === null || (!a && !b) || !jour || (!m && !n);
  const champs: Partial<Ecriture> | Partial<Mouvement> = m ? { date: jour, libelle: libelle.trim(), montant: a ?? 0 } : { date: jour, libelle: libelle.trim(), compte: n, piece: piece.trim(), debit: a ?? 0, credit: b ?? 0 };
  const inchange = Object.entries(champs).every(([k, v]) => (l as unknown as Record<string, unknown>)[k] === v);
  const montant = (nom: string, v: string, set: (v: string) => void, lu: number | null) => <label className="champ montant"><span>{nom}</span><input inputMode="decimal" value={v} aria-invalid={lu === null} onChange={(x) => set(x.target.value)} />{lu === null && <small className="negatif">Écrivez un montant, par exemple 1 250,00.</small>}</label>;
  return <form onSubmit={(x) => { x.preventDefault(); if (!faux) rectifier(champs); }}>
    <p className="note-texte">Recopiez ce qui est écrit sur le document. La ligne sera rectifiée partout : anomalies, indice, courriers et rapport. Si le document lui-même est faux, ne changez rien ici.</p>
    {l.source && <div><button type="button" className="btn" onClick={() => voir(l.source!)}><Icone c={G.document} />Voir le document</button></div>}
    <div className="grille-champs">
      <label className="champ"><span>Date</span><input type="date" required value={jour} onChange={(x) => setJour(x.target.value)} /></label>
      {m ? montant("Montant, négatif pour une sortie", un, setUn, a) : <label className="champ"><span>Pièce</span><input value={piece} onChange={(x) => setPiece(x.target.value)} /></label>}
      <label className="champ large"><span>Libellé</span><input value={libelle} onChange={(x) => setLibelle(x.target.value)} /></label>
      {!m && <label className="champ large"><span>Compte</span><input required value={compte} onChange={(x) => setCompte(x.target.value)} /></label>}
      {!m && montant("Débit", un, setUn, a)}{!m && montant("Crédit", deux, setDeux, b)}
    </div>
    <footer>{l.lu && <button type="button" className="btn danger" onClick={retablir}>Revenir à la lecture d'origine</button>}<span className="pousse" /><button type="button" className="btn" onClick={fermer}>Fermer</button><button className="btn principal" disabled={faux || inchange}>Rectifier</button></footer>
  </form>;
}
export const DialogueLecture = (p: Parameters<typeof FormLecture>[0]) => <Dialogue titre="Erreur de lecture" fermer={p.fermer}>
  <p className="copiable" style={{ marginBottom: 12 }}><span className="fort">{p.l.libelle}</span>, {date(p.l.date)}, {euros(estMouvement(p.l) ? p.l.montant : p.l.debit - p.l.credit)}</p><FormLecture {...p} /></Dialogue>;
