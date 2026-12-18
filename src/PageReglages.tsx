// Réglages : exercices, immeuble, sensibilité, sauvegarde et historique.
import { useEffect, useState } from "react";
import { pluriel, plusJours } from "./format.ts";
import { nouvelExercice, type Copropriete as Copro, type Donnees, type Dossier, type Exercice, type Parametres } from "./modele.ts";
import { date as ecrireDate, euros } from "./format.ts";
import * as natif from "./natif.ts";
import { Champ, ChampMontant, ChampNombre, Choix, Dialogue, G, Icone } from "./ui.tsx";

interface Props {
  d: Donnees; dossier: Dossier; ex: Exercice; nomExercice: (e: Exercice) => string; modifier: (p: Partial<Exercice>) => void;
  garder: (d: Donnees, message?: string) => void; lireEtat: () => Donnees; sauver: () => void; restaurer: () => void;
}
const finSuivante = (debut: string) => { const a = +debut.slice(0, 4) + 1; return plusJours(`${a}${debut.slice(4)}`, -1); };

export function PageReglages({ d, dossier, ex, nomExercice, modifier, garder, lireEtat, sauver, restaurer }: Props) {
  const [suppression, setSuppression] = useState<"dossier" | "exercice" | null>(null), [coches, setCoches] = useState<string[]>([]);
  const aSupprimer = dossier.exercices.filter((e) => coches.includes(e.id)), tous = aSupprimer.length === dossier.exercices.length;
  const c = dossier.copro, p = ex.parametres, [actions, setActions] = useState<natif.Action[]>([]), historique = [...(dossier.historique ?? [])].reverse();
  useEffect(() => { natif.journal().then(setActions).catch(() => {}); }, [d]);
  const changer = (x: Partial<Dossier>, texte?: string) => { const a = lireEtat(); garder({ ...a, dossiers: a.dossiers.map((o) => (o.id === dossier.id ? { ...o, ...x } : o)) }, texte); };
  const copro = (x: Partial<Copro>) => changer({ copro: { ...lireEtat().dossiers.find((o) => o.id === dossier.id)!.copro, ...x } });
  const param = (x: Partial<Parametres>) => { const a = lireEtat().dossiers.find((o) => o.id === dossier.id)!.exercices.find((e) => e.id === ex.id)!; modifier({ parametres: { ...a.parametres, ...x } }); };
  const montant = (cle: "forfaitSyndic" | "seuilConcurrence" | "seuilConseil" | "cotisationTravaux" | "planTravaux") => ({ valeur: p[cle] || null, changer: (v: number | null) => param({ [cle]: Math.max(0, v ?? 0) }) });

  const ajouter = (sens: 1 | -1) => {
    const tri = [...dossier.exercices].sort((a, b) => (a.debut < b.debut ? -1 : 1));
    const debut = sens > 0 ? plusJours(tri.at(-1)!.fin, 1) : `${+tri[0].debut.slice(0, 4) - 1}${tri[0].debut.slice(4)}`;
    const fin = sens > 0 ? finSuivante(debut) : plusJours(tri[0].debut, -1);
    const n = nouvelExercice(debut, fin, sens > 0 ? { parametres: { ...tri.at(-1)!.parametres } } : {});
    garder({ ...d, exerciceId: n.id, dossiers: d.dossiers.map((o) => (o.id === dossier.id ? { ...o, exercices: [...o.exercices, n] } : o)) }, `${nomExercice(n)} ajouté.`);
  };
  const supprimer = () => {
    if (suppression === "dossier") { const dossiers = d.dossiers.filter((o) => o.id !== dossier.id), o = dossiers[0]; garder({ ...d, dossiers, dossierId: o?.id ?? "", exerciceId: o?.exercices.at(-1)!.id ?? "" }, "Copropriété supprimée."); }
    else {
      const exercices = dossier.exercices.filter((e) => !coches.includes(e.id)), recent = [...exercices].sort((a, b) => (a.fin < b.fin ? 1 : -1))[0];
      garder({ ...d, exerciceId: coches.includes(ex.id) ? recent.id : ex.id, dossiers: d.dossiers.map((o) => (o.id === dossier.id ? { ...o, exercices } : o)) }, aSupprimer.length > 1 ? `${aSupprimer.length} exercices supprimés.` : "Exercice supprimé.");
      setCoches([]);
    }
    setSuppression(null);
  };

  return <div className="reglages">
    <section className="carte"><h2>Exercices</h2><p className="note-texte" style={{ marginBottom: 10 }}>Ajoutez d'autres exercices et leurs comptes pour les comparer. Cochez ceux que vous voulez supprimer.</p>
      <ul className="lignes">{[...dossier.exercices].sort((a, b) => (a.fin < b.fin ? 1 : -1)).map((e) => <li key={e.id}><label className="rang"><input type="checkbox" checked={coches.includes(e.id)} onChange={() => setCoches(coches.includes(e.id) ? coches.filter((i) => i !== e.id) : [...coches, e.id])} />
        <span className="qui"><span className="fort">{nomExercice(e)}</span><br /><span className="doux petit">{e.ecritures.length || e.mouvements.length ? `${pluriel(e.ecritures.length, "écriture")}, ${pluriel(e.mouvements.length, "mouvement")} de banque` : "Aucun compte importé"}</span></span>{e.id === ex.id && <span className="badge neutre">Ouvert</span>}</label></li>)}</ul>
      <div className="actions" style={{ marginTop: 14 }}><button className="btn" onClick={() => ajouter(-1)}><Icone c={G.plus} />Exercice précédent</button><button className="btn" onClick={() => ajouter(1)}><Icone c={G.plus} />Exercice suivant</button>
        <button className="btn danger" disabled={!aSupprimer.length || tous} onClick={() => setSuppression("exercice")}><Icone c={G.corbeille} />{aSupprimer.length > 1 ? `Supprimer ${aSupprimer.length} exercices` : "Supprimer l'exercice coché"}</button></div>
      {tous && <p className="note-texte" style={{ marginTop: 10 }}>Une copropriété garde au moins un exercice. Pour tout effacer, utilisez « Supprimer cette copropriété » en bas de la page.</p>}</section>
    <section className="carte"><h2>Immeuble et syndic</h2><div className="grille-champs">
      <Champ large nom="Nom de la copropriété" valeur={c.nom} changer={(v) => { if (v.trim()) copro({ nom: v.trim() }); }} />
      <Champ large nom="Adresse" valeur={c.adresse} changer={(adresse) => copro({ adresse })} />
      <Champ nom="Nom du syndic" aide="Sert à repérer ses factures et ses virements." valeur={c.syndic} changer={(syndic) => copro({ syndic })} />
      <label className="champ"><span>Type de syndic</span><select value={c.syndicType} onChange={(e) => copro({ syndicType: e.target.value as Copro["syndicType"] })}><option value="professionnel">Professionnel</option><option value="benevole">Bénévole</option><option value="cooperatif">Coopératif</option></select></label>
      <ChampNombre nom="Nombre de lots" aide="Au-delà de 200 lots, le seuil d'alerte des impayés passe à 15 %." valeur={c.lotsPrincipaux} changer={(lotsPrincipaux) => copro({ lotsPrincipaux })} />
      <ChampNombre nom="Total des tantièmes" aide="Inscrit dans le règlement de copropriété." valeur={c.tantiemes} changer={(tantiemes) => copro({ tantiemes })} />
      <ChampNombre nom="Année de construction" aide="Fixe les obligations sur les travaux." valeur={c.anneeConstruction} changer={(v) => copro({ anneeConstruction: Math.round(v) })} />
    </div></section>
    <section className="carte"><h2>Décisions d'assemblée pour {nomExercice(ex).replace(/^E/, "l'e")}</h2><div className="grille-champs">
      <ChampMontant nom="Forfait annuel du syndic, TTC" aide="Article 7.1.5 du contrat type." {...montant("forfaitSyndic")} />
      <ChampMontant nom="Cotisation annuelle au fonds de travaux" aide="Vide : lue dans les comptes (compte 105)." {...montant("cotisationTravaux")} />
      <ChampMontant nom="Seuil de mise en concurrence" {...montant("seuilConcurrence")} />
      <ChampMontant nom="Seuil de consultation du conseil syndical" {...montant("seuilConseil")} />
      <ChampMontant nom="Montant du plan pluriannuel de travaux adopté" aide="Vide si l'assemblée n'en a adopté aucun." {...montant("planTravaux")} />
    </div></section>
    <section className="carte"><h2>Sensibilité des contrôles</h2><div className="grille-champs">
      <ChampNombre nom="Dépassement de budget toléré, en %" valeur={p.toleranceBudget} changer={(v) => param({ toleranceBudget: v || 10 })} />
      <ChampNombre nom="Variation annuelle tolérée, en %" valeur={p.toleranceAnnuelle} changer={(v) => param({ toleranceAnnuelle: v || 20 })} />
      <ChampNombre nom="Délai normal de passage en banque, en jours" valeur={p.delaiBanque} changer={(v) => param({ delaiBanque: Math.round(v) || 45 })} />
    </div></section>
    <section className="carte"><h2>Application</h2><div className="pile">
      <Choix nom="Thème" options={[["auto", "Comme Windows"], ["clair", "Clair"], ["sombre", "Sombre"]]} valeur={d.theme} changer={(theme) => garder({ ...d, theme })} />
      <p className="note-texte">Tout reste sur cet ordinateur, dans une base locale. Chaque jour, une copie de vos analyses est faite automatiquement. La sauvegarde complète réunit vos analyses et vos documents dans un seul fichier, non chiffré : gardez-le en lieu sûr.</p>
      <div className="actions"><button className="btn" onClick={sauver}><Icone c={G.enregistrer} />Sauvegarder</button><button className="btn" onClick={restaurer}>Restaurer</button><button className="btn danger" onClick={() => setSuppression("dossier")}><Icone c={G.corbeille} />Supprimer cette copropriété</button></div></div></section>
    <section className="carte"><h2>Historique des analyses</h2>{historique.length ? <div className="preuves"><table><thead><tr><th>Jour</th><th>Exercice</th><th className="d">Indice</th><th className="d">Anomalies</th><th className="d">À justifier</th></tr></thead><tbody>{historique.slice(0, 40).map((h) => { const e = dossier.exercices.find((x) => x.id === h.exerciceId); return <tr key={h.date + h.exerciceId}><td>{ecrireDate(h.date)}</td><td>{e ? nomExercice(e) : "Exercice supprimé"}</td><td className="d">{h.note ?? "–"}</td><td className="d">{h.anomalies}</td><td className="d">{euros(h.enjeu)}</td></tr>; })}</tbody></table></div> : <p className="doux">Aucune analyse enregistrée.</p>}</section>
    <section className="carte"><h2>Journal de vos actions</h2>{actions.length ? <ul className="lignes defile">{actions.map((a, i) => <li key={i}><div className="rang"><span className="doux num petit">{ecrireDate(a.date.slice(0, 10))} {a.date.slice(11, 16)}</span><span className="qui">{a.texte}</span></div></li>)}</ul> : <p className="doux">Rien pour l'instant.</p>}</section>
    {suppression && <Dialogue titre={suppression === "dossier" ? `Supprimer ${c.nom} ?` : (aSupprimer.length > 1 ? `Supprimer ${aSupprimer.length} exercices ?` : "Supprimer cet exercice ?")} fermer={() => setSuppression(null)}>{suppression === "exercice" && <p className="fort" style={{ marginBottom: 8 }}>{aSupprimer.map(nomExercice).join(", ")}</p>}<p>Les comptes importés et votre suivi seront effacés. Vos fichiers d'origine ne sont pas touchés.</p>
      <footer><span className="pousse" /><button className="btn" onClick={() => setSuppression(null)}>Annuler</button><button className="btn danger" onClick={supprimer}>Supprimer</button></footer></Dialogue>}
  </div>;
}
