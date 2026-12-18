// Les livrables de l'audit : rapport PDF, classeur Excel, courrier et relance, avec un aperçu.
import { useEffect, useMemo, useState } from "react";
import { nomExercice, toutAnalyser } from "./analyses.ts";
import { ouvertes, type Commun } from "./commun.ts";
import { chargerDroit } from "./droit.ts";
import { classeurAudit } from "./export.ts";
import { aujourdhui, pluriel } from "./format.ts";
import { changerStatut, enRetard, type Indice } from "./indice.ts";
import * as natif from "./natif.ts";
import { pluriannuel } from "./pluriannuel.ts";
import { courrierHtml, rapportHtml, relanceHtml } from "./rapport.ts";
import { Choix, G, Icone, Rien } from "./ui.tsx";

type Quoi = "rapport" | "courrier" | "relance";
export function PageRapport({ b, ex, dossier, i, modifier, aller, dire, vue: vueInitiale = "rapport" }: Commun & { i: Indice; dire: (texte: string, grave?: boolean) => void; vue?: Quoi }) {
  const [vue, setVue] = useState<Quoi>(vueInitiale), [dateDroit, setDateDroit] = useState(""), [occupe, setOccupe] = useState(""), jour = aujourdhui();
  useEffect(() => { chargerDroit().then((x) => setDateDroit(x.date)).catch(() => setDateDroit(jour)); }, [jour]);
  const l = ouvertes(ex, b.constats), aDater = l.filter((k) => !ex.suivis[k.id]?.demandeLe), retards = l.filter((k) => enRetard(ex.suivis[k.id], jour)), nom = `${dossier.copro.nom} ${ex.fin.slice(0, 4)}`;
  const matiere = useMemo(() => { const t = toutAnalyser(dossier); return { ...t, p: pluriannuel(t.bilans, t.fiches, 10) }; }, [dossier]);
  const html = useMemo(() => (!dateDroit ? "" : vue === "rapport" ? rapportHtml({ d: dossier, b, i, dateDroit, ...matiere, nomExercice }) : vue === "courrier" ? courrierHtml(dossier, ex, l) : relanceHtml(dossier, ex, retards, jour)), [dateDroit, vue, dossier, b, i, matiere]);
  if (!ex.ecritures.length && !ex.mouvements.length) return <div className="carte"><Rien titre="Rien à raconter pour l'instant"><p>Le rapport se remplit à mesure que vous importez des documents.</p><button className="btn principal" onClick={() => aller("documents")}><Icone c={G.importer} />Importer des documents</button></Rien></div>;
  const lancer = (quoi: string, f: () => Promise<string | null>) => { setOccupe(quoi); f().then((c) => { if (c) dire(`Enregistré : ${c}`); }).catch((e) => dire(e instanceof Error ? e.message : String(e), true)).finally(() => setOccupe("")); };
  // L'application n'envoie rien : c'est l'utilisateur qui confirme la date de la demande.
  const noter = () => { const suivis = { ...ex.suivis }; for (const k of aDater) { const s = suivis[k.id]; suivis[k.id] = s?.statut === "confirmee" ? { ...s, demandeLe: jour } : changerStatut(s, "demandee", jour); } modifier({ suivis }, `${pluriel(aDater.length, "demande datée", "demandes datées")} d'aujourd'hui.`); };
  const NOMS: Record<Quoi, string> = { rapport: "Rapport d'audit", courrier: "Courrier au syndic", relance: "Relance au syndic" }, rien = (vue === "relance" && !retards.length) || (vue === "courrier" && !l.length);
  return <>
    <div className="livrables">
      <section className="carte livrable"><span className="etat ok"><Icone c={G.rapport} /></span><h3>Rapport d'audit</h3><p className="doux petit">Synthèse, indice, banque, doublons, fournisseurs, questions.</p><button className="btn principal" disabled={!!occupe || !dateDroit} onClick={() => lancer("rapport", () => natif.exporterPdf(`Rapport d'audit ${nom}.pdf`, rapportHtml({ d: dossier, b, i, dateDroit, ...matiere, nomExercice })))}>{occupe === "rapport" ? "Fabrication…" : "Créer le PDF"}</button></section>
      <section className="carte livrable"><span className="etat ok"><Icone c={G.tableau} /></span><h3>Classeur Excel</h3><p className="doux petit">Anomalies, factures, postes, banque, fournisseurs, années.</p><button className="btn" disabled={!!occupe} onClick={() => lancer("excel", () => natif.exporter(`Audit ${nom}.xlsx`, "xlsx", classeurAudit(dossier, b, i, matiere.fiches, matiere.p, nomExercice) as Uint8Array<ArrayBuffer>))}>Créer le classeur</button></section>
      <section className="carte livrable"><span className="etat attention"><Icone c={G.courrier} /></span><h3>Courrier au syndic</h3><p className="doux petit">{l.length ? `${pluriel(l.length, "question")} à poser, avec les textes de loi.` : "Aucune question en suspens."}</p><button className="btn" disabled={!!occupe || !l.length} onClick={() => lancer("courrier", () => natif.exporterPdf(`Courrier au syndic ${nom}.pdf`, courrierHtml(dossier, ex, l)))}>{occupe === "courrier" ? "Fabrication…" : "Créer le PDF"}</button>{aDater.length > 0 && <button className="lien" onClick={noter}>C'est envoyé : dater {pluriel(aDater.length, "demande")}</button>}</section>
      <section className="carte livrable"><span className={`etat ${retards.length ? "alerte" : "neutre"}`}><Icone c={G.historique} /></span><h3>Relance</h3><p className="doux petit">{retards.length ? `${pluriel(retards.length, "demande")} sans réponse depuis plus d'un mois.` : "Aucune demande en retard."}</p><button className="btn" disabled={!!occupe || !retards.length} onClick={() => lancer("relance", () => natif.exporterPdf(`Relance au syndic ${nom}.pdf`, relanceHtml(dossier, ex, retards, jour)))}>{occupe === "relance" ? "Fabrication…" : "Créer le PDF"}</button></section>
    </div>
    <div className="filtres"><h2>Aperçu</h2><Choix nom="Aperçu" options={Object.entries(NOMS) as [Quoi, string][]} valeur={vue} changer={setVue} /></div>
    {rien ? <div className="carte"><p className="doux">{vue === "relance" ? "Aucune demande n'attend depuis plus d'un mois." : "Aucune question en suspens."}</p></div> : html && <iframe className="feuille-rapport" title={NOMS[vue]} sandbox="" srcDoc={html} />}
  </>;
}
