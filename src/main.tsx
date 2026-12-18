import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/figtree";
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { nomExercice, toutAnalyser } from "./analyses.ts";
import { ouvertes, type Cible, type Commun, type Page } from "./commun.ts";
import { controler } from "./controles.ts";
import { dossierDemo } from "./demo.ts";
import { Documents } from "./Documents.tsx";
import { aujourdhui, date, euros, plusJours, sansAccent } from "./format.ts";
import { enRetard, indice } from "./indice.ts";
import { COPRO, donneesVides, nouvelExercice, valider, type Donnees, type Dossier, type Exercice } from "./modele.ts";
import * as natif from "./natif.ts";
import { PageAccueil } from "./PageAccueil.tsx";
import { PageAnomalies } from "./PageAnomalies.tsx";
import { PageRapport } from "./PageRapport.tsx";
import { PageReglages } from "./PageReglages.tsx";
import { PageAnnees, PageAvis, PageFournisseurs, PageIndice } from "./PagesAnalyse.tsx";
import { PageBanque, PageCoproprietaires, PageFactures, PagePostes } from "./PagesComptes.tsx";
import { PageControles, PageDroit } from "./PagesDroit.tsx";
import { nomType } from "./pieces.ts";
import { Ciel } from "./Scene.tsx";
import { Dialogue, G, Icone, Voir } from "./ui.tsx";
import { Visionneuse } from "./Visionneuse.tsx";
import "./styles.css";

const NAV: [string, [Page, string, string][]][] = [
  ["", [["accueil", "Accueil", G.accueil], ["documents", "Documents", G.importer]]],
  ["Enquêter", [["anomalies", "Anomalies", G.alerte], ["factures", "Factures", G.facture], ["banque", "Banque", G.banque], ["postes", "Postes de charges", G.liste], ["fournisseurs", "Fournisseurs", G.camion], ["coproprietaires", "Copropriétaires", G.gens], ["annees", "Années", G.comparer], ["comparaison", "Comparaison", G.comparer]]],
  ["Conclure", [["indice", "Indice du syndic", G.jauge], ["controles", "Contrôles", G.taches], ["avis", "Avis des habitants", G.sourire], ["rapport", "Rapport", G.rapport]]],
  ["Autour", [["droit", "Textes de loi", G.livres], ["reglages", "Réglages", G.reglages]]],
];
const PAGES = new Map(NAV.flatMap(([, l]) => l).map(([id, nom, ic]) => [id, { nom, ic }]));
const SOUS: Partial<Record<Page, string>> = {
  annees: "Les dépenses de plusieurs exercices, à comparer et à corriger.", comparaison: "Deux exercices face à face : les écarts et les anomalies à vérifier.", indice: "Indice de performance et de transparence : une note sur 100, selon sept critères.", avis: "La satisfaction réelle, recueillie par enquête.",
  fournisseurs: "Ce que chacun a facturé, ses coordonnées et ses contrats.", banque: "Chaque mouvement du relevé, face à son écriture. À vous de valider.",
};
interface Info { texte: string; annuler?: Donnees; grave?: boolean }
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const Logo = () => <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M12 60V24L32 8l20 16v36Z" fill="#fff4df" /><path d="M6 27 32 6l26 21" fill="none" stroke="#ff6b4a" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /><circle cx="31" cy="36" r="11" fill="#ffc53d" stroke="#16244a" strokeWidth="5" /><path d="m39.500 44.500 9 9" stroke="#16244a" strokeWidth="6.500" strokeLinecap="round" /></svg>;

function App() {
  const [d, setD] = useState<Donnees | null>(null), [blocage, setBlocage] = useState(""), [info, setInfo] = useState<Info | null>(null), [occupe, setOccupe] = useState("");
  const [lieu, setLieu] = useState<{ page: Page; cible: Cible; n: number }>({ page: "accueil", cible: {}, n: 0 }), [creation, setCreation] = useState(false), [aRestaurer, setARestaurer] = useState<Donnees | null>(null), [cherche, setCherche] = useState(false), [vue, setVue] = useState("");
  const contenu = useRef<HTMLElement>(null), courant = useRef<Donnees | null>(null);
  courant.current = d;

  useEffect(() => {
    natif.charger().then((c) => {
      const n = c.contenu ? valider(JSON.parse(c.contenu)) : donneesVides();
      setD(n);
      if (c.avertissement) setInfo({ texte: c.avertissement, grave: true });
      // Ménage des documents retirés, seulement quand l'état a été lu sans incident.
      else if (c.contenu) natif.purger(n.dossiers.flatMap((o) => o.pieces?.map((p) => p.id) ?? [])).catch(() => {});
    }).catch((e) => setBlocage(message(e)));
    // Un fichier lâché hors de la zone prévue ne doit pas remplacer l'application.
    const bloquer = (e: DragEvent) => e.preventDefault(), touche = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCherche(true); } };
    addEventListener("dragover", bloquer); addEventListener("drop", bloquer); addEventListener("keydown", touche);
    return () => { removeEventListener("dragover", bloquer); removeEventListener("drop", bloquer); removeEventListener("keydown", touche); };
  }, []);
  const theme = d?.theme;
  useEffect(() => { if (theme) { document.documentElement.dataset.theme = theme; natif.themeFenetre(theme).catch(() => {}); } }, [theme]);
  useEffect(() => { if (!info || info.grave) return; const t = setTimeout(() => setInfo(null), 7000); return () => clearTimeout(t); }, [info]);
  useEffect(() => { contenu.current?.scrollTo(0, 0); }, [lieu]);

  const sauver = useCallback((n: Donnees, action?: string) => { courant.current = n; setD(n); natif.enregistrer(JSON.stringify(n), action).catch((e) => setInfo({ texte: message(e), grave: true })); }, []);
  const garder = useCallback((n: Donnees, texte?: string, annulable = true) => { const avant = courant.current; sauver(n, texte); setInfo(texte ? { texte, annuler: annulable && avant ? avant : undefined } : null); }, [sauver]);
  const modifierDossier = useCallback<Commun["modifierDossier"]>((f, texte, exerciceId) => {
    // L'état le plus récent : deux champs peuvent s'enregistrer dans le même instant.
    const a = courant.current!;
    garder({ ...a, exerciceId: exerciceId ?? a.exerciceId, dossiers: a.dossiers.map((o) => (o.id === a.dossierId ? f(o) : o)) }, texte);
  }, [garder]);
  const modifier = useCallback<Commun["modifier"]>((p, texte) => { const id = courant.current!.exerciceId; modifierDossier((o) => ({ ...o, exercices: o.exercices.map((e) => (e.id === id ? { ...e, ...p } : e)) }), texte); }, [modifierDossier]);
  const aller = useCallback((page: Page, cible: Cible = {}) => setLieu((l) => ({ page, cible, n: l.n + 1 })), []);
  const dire = useCallback((texte: string, grave?: boolean) => setInfo({ texte, grave }), []);

  const dossier = d?.dossiers.find((o) => o.id === d.dossierId), ex = dossier?.exercices.find((e) => e.id === d?.exerciceId), jour = aujourdhui();
  const bilan = useMemo(() => (dossier && ex ? controler(dossier, ex) : null), [dossier, ex]), note = useMemo(() => (bilan ? indice(bilan, jour) : null), [bilan, jour]);
  // Une ligne d'historique par jour et par exercice, tenue à jour en silence.
  useEffect(() => {
    if (!bilan || !note || !dossier || !ex?.ecritures.length) return;
    const h = { date: jour, exerciceId: ex.id, note: note.note, anomalies: ouvertes(ex, bilan.constats).length, enjeu: bilan.enjeu }, l = dossier.historique ?? [], vu = l.find((x) => x.date === jour && x.exerciceId === ex.id);
    if (vu && vu.note === h.note && vu.anomalies === h.anomalies && vu.enjeu === h.enjeu) return;
    const a = courant.current!;
    sauver({ ...a, dossiers: a.dossiers.map((o) => (o.id === dossier.id ? { ...o, historique: [...l.filter((x) => x !== vu), h].slice(-400) } : o)) });
  }, [bilan, note]);

  if (blocage) return <main className="blocage"><div className="carte"><h2>Vos données n'ont pas pu être ouvertes</h2><p>{blocage}</p><p className="doux">Elles n'ont pas été modifiées. Fermez l'application puis relancez-la.</p></div></main>;
  if (!d) return null;

  const restaurer = () => natif.restaurer().then((t) => { if (t) setARestaurer(valider(JSON.parse(t))); }).catch((e) => dire(message(e), true));
  const voirExemple = async () => {
    setOccupe("Construction de l'immeuble…");
    try {
      const { dossier: o, fichiers } = await dossierDemo(jour);
      for (const f of fichiers) await natif.deposer(f.id, f.nom, f.octets);
      const a = courant.current!;
      sauver({ ...a, dossiers: [...a.dossiers.filter((x) => x.id !== o.id), o], dossierId: o.id, exerciceId: o.exercices.at(-1)!.id }, "Copropriété de démonstration ouverte.");
      aller("accueil");
    } catch (e) { dire(message(e), true); }
    setOccupe("");
  };
  const creer = (nom: string, debut: string, fin: string) => { const e = nouvelExercice(debut, fin), id = crypto.randomUUID(); garder({ ...d, dossiers: [...d.dossiers, { id, copro: { ...COPRO, nom }, exercices: [e] }], dossierId: id, exerciceId: e.id }); setCreation(false); aller("documents"); };
  const piece = dossier?.pieces?.find((p) => p.id === vue);
  const dialogues = <>
    {creation && <NouveauDossier fermer={() => setCreation(false)} creer={creer} />}
    {aRestaurer && <Dialogue titre="Remplacer vos données actuelles ?" fermer={() => setARestaurer(null)}><p>La sauvegarde contient {aRestaurer.dossiers.map((o) => o.copro.nom).join(", ") || "un dossier vide"}. Elle remplacera ce qui est ouvert maintenant.</p>
      <footer><span className="pousse" /><button className="btn" onClick={() => setARestaurer(null)}>Annuler</button><button className="btn principal" onClick={() => { garder(aRestaurer, "Sauvegarde restaurée."); setARestaurer(null); }}>Remplacer</button></footer></Dialogue>}
    {piece && dossier && <Visionneuse key={piece.id} p={piece} dossier={dossier} modifierDossier={modifierDossier} fermer={() => setVue("")} />}
    <div className="infos" role="status">{info && <div className={`message ${info.grave ? "grave" : ""}`}><span>{info.texte}</span>{info.annuler && <button className="lien" onClick={() => { sauver(info.annuler!, `Annulé : ${info.texte}`); setInfo(null); }}>Annuler</button>}<button className="fermer" aria-label="Fermer le message" onClick={() => setInfo(null)}><Icone c={G.croix} /></button></div>}</div>
  </>;

  if (!dossier || !ex || !bilan || !note) return <main className="bienvenue"><Ciel note={90} />
    <div><h1>Menez l'enquête sur les comptes de votre immeuble</h1><p>Déposez les comptes du syndic, les relevés de banque et les factures. Copro Audit les croise ligne à ligne et allume les fenêtres où il faut regarder.</p>
      <div className="actions"><button className="btn principal" onClick={() => setCreation(true)}><Icone c={G.plus} />Ajouter ma copropriété</button><button className="btn" disabled={!!occupe} onClick={() => void voirExemple()}>{occupe || "Visiter un exemple"}</button></div>
      <p className="petit" style={{ margin: "18px 0 0" }}><button className="lien" onClick={() => void restaurer()}>Restaurer une sauvegarde</button></p></div>
    <Vitrine />{dialogues}</main>;

  const { page, cible, n } = lieu, commun: Commun = { b: bilan, ex, dossier, modifier, modifierDossier, aller }, l = ouvertes(ex, bilan.constats);
  const ouvrirExercice = (id: string, c: Cible = {}) => { sauver({ ...courant.current!, exerciceId: id }); aller(c.constat || c.code ? "anomalies" : Object.keys(c).length ? page : "accueil", c); };
  const corps = {
    accueil: () => <PageAccueil {...commun} i={note} ouvrirExercice={ouvrirExercice} />, documents: () => <Documents {...commun} cible={cible} />, anomalies: () => <PageAnomalies {...commun} cible={cible} />, factures: () => <PageFactures {...commun} />, banque: () => <PageBanque {...commun} />,
    postes: () => <PagePostes {...commun} cible={cible} />, fournisseurs: () => <PageFournisseurs {...commun} cible={cible} ouvrirExercice={ouvrirExercice} />, coproprietaires: () => <PageCoproprietaires {...commun} />, annees: () => <PageAnnees key="annees" {...commun} ouvrirExercice={ouvrirExercice} />, comparaison: () => <PageAnnees key="comparaison" {...commun} ouvrirExercice={ouvrirExercice} comparer />,
    indice: () => <PageIndice {...commun} i={note} relancer={() => aller("rapport", { attente: true })} retards={l.filter((k) => enRetard(ex.suivis[k.id], jour)).length} />, controles: () => <PageControles {...commun} />, avis: () => <PageAvis {...commun} />,
    rapport: () => <PageRapport {...commun} i={note} dire={dire} vue={cible.attente ? "relance" : "rapport"} />, droit: () => <PageDroit cible={cible} />,
    reglages: () => <PageReglages d={d} dossier={dossier} ex={ex} nomExercice={nomExercice} modifier={modifier} garder={(x, t) => garder(x, t)} lireEtat={() => courant.current!} sauver={() => void natif.sauvegarder(`Copro Audit ${dossier.copro.nom} ${jour}.copro`).then((c) => { if (c) dire(`Sauvegarde enregistrée : ${c}`); }).catch((e) => dire(message(e), true))} restaurer={() => void restaurer()} />,
  }[page];
  return <Voir.Provider value={setVue}><div className="appli">
    <nav aria-label="Pages">
      <div className="marque"><Logo /><span>Copro Audit<small>Intelligence</small></span></div>
      <div className="dossier">
        <select aria-label="Copropriété" value={dossier.id} onChange={(e) => { if (e.target.value === "+") return setCreation(true); if (e.target.value === "?") return void voirExemple(); const o = d.dossiers.find((x) => x.id === e.target.value)!; sauver({ ...d, dossierId: o.id, exerciceId: [...o.exercices].sort((a, b) => (a.fin < b.fin ? 1 : -1))[0].id }); aller("accueil"); }}>{d.dossiers.map((o) => <option key={o.id} value={o.id}>{o.copro.nom}</option>)}<option value="+">Ajouter une copropriété…</option>{!d.dossiers.some((o) => o.exemple) && <option value="?">Visiter l'exemple…</option>}</select>
        <select aria-label="Exercice" value={ex.id} onChange={(e) => { if (e.target.value === "+") return aller("reglages"); sauver({ ...d, exerciceId: e.target.value }); aller(page); }}>{[...dossier.exercices].sort((a, b) => (a.fin < b.fin ? 1 : -1)).map((e) => <option key={e.id} value={e.id}>{nomExercice(e)}</option>)}<option value="+">Ajouter ou supprimer…</option></select>
      </div>
      <button className="aller-vite" onClick={() => setCherche(true)}><Icone c={G.loupe} />Chercher<kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}</kbd></button>
      {NAV.map(([groupe, pages]) => <div key={groupe} style={{ display: "contents" }}>{groupe && <div className="groupe">{groupe}</div>}{pages.map(([id, nom, ic]) => <button key={id} className={`page-nav ${page === id ? "actif" : ""}`} aria-current={page === id ? "page" : undefined} onClick={() => aller(id)}><Icone c={ic} /><span>{nom}</span>{id === "anomalies" && l.length > 0 && <span className="compte num">{l.length}</span>}</button>)}</div>)}
    </nav>
    <main ref={contenu}><div className={`page ${page === "anomalies" || page === "droit" ? "pleine" : ""}`}>
      {page !== "accueil" && <header><h1>{PAGES.get(page)!.nom}</h1>{SOUS[page] && <p>{SOUS[page]}</p>}</header>}
      {dossier.exemple && page === "accueil" && <div className="bandeau"><Icone c={G.info} /><span>Cette copropriété est fictive. Ses comptes contiennent des anomalies volontaires.</span><button className="btn" onClick={() => setCreation(true)}>Ajouter ma copropriété</button></div>}
      <div key={`${page}${n}${ex.id}`} style={{ display: "contents" }}>{corps()}</div>
    </div></main>
    {cherche && <RechercheGlobale {...commun} fermer={() => setCherche(false)} voir={setVue} />}
    {dialogues}
  </div></Voir.Provider>;
}

/** L'immeuble de l'écran d'accueil, sans données. */
function Vitrine() {
  const allumees = new Set([1, 4, 6, 11]);
  return <svg className="immeuble" viewBox="0 0 520 470" aria-hidden="true"><path className="toit" d="M36 92 72 30q4-8 14-8h348q10 0 14 8l36 62Z" /><g className="cheminee"><rect x="110" y="0" width="38" height="26" rx="2" /><rect x="366" y="0" width="38" height="26" rx="2" /></g>{[160, 260, 360].map((x) => <circle key={x} className="lucarne" cx={x} cy="60" r="16" />)}<rect className="mur" x="46" y="92" width="428" height="366" />
    {[0, 1, 2].flatMap((y) => [0, 1, 2, 3].map((x) => <g key={`${x}${y}`} className={`fenetre ${allumees.has(y * 4 + x) ? (x === 2 ? "alerte" : "attention") : ""}`}><path className="vitre" d={`M${74 + x * 98} ${176 + y * 88}v-44q0-14 14-14h50q14 0 14 14v44Z`} /><rect className="appui" x={70 + x * 98} y={176 + y * 88} width="86" height="5" rx="2" /></g>))}
    {[0, 1, 2].map((y) => <rect key={y} className="corniche" x="38" y={96 + y * 88} width="444" height="7" rx="3" />)}<rect className="corniche" x="38" y="360" width="444" height="7" rx="3" /><rect x="222" y="386" width="76" height="72" rx="10" fill="#26386e" /><circle cx="284" cy="424" r="4" fill="#ffc53d" /><path className="trottoir" d="M0 458h520v12H0Z" /></svg>;
}

interface Trouve { cle: string; ic: string; titre: string; sous: string; faire: () => void }
function RechercheGlobale({ b, ex, dossier, aller, fermer, voir }: Commun & { fermer: () => void; voir: (id: string) => void }) {
  const [q, setQ] = useState(""), [rang, setRang] = useState(0), mots = sansAccent(q).split(/\s+/).filter(Boolean);
  const l = useMemo((): Trouve[] => {
    if (!mots.length) return [...PAGES].map(([id, { nom, ic }]) => ({ cle: id, ic, titre: nom, sous: "Page", faire: () => aller(id) }));
    const g = (s: string) => { const t = sansAccent(s); return mots.every((m) => t.includes(m)); }, r: Trouve[] = [];
    for (const [id, { nom, ic }] of PAGES) if (g(nom)) r.push({ cle: id, ic, titre: nom, sous: "Page", faire: () => aller(id) });
    r.push(...b.constats.filter((k) => g(`${k.titre} ${k.detail}`)).slice(0, 8).map((k) => ({ cle: k.id, ic: G.alerte, titre: k.titre, sous: "Anomalie", faire: () => aller("anomalies", { constat: k.id }) })));
    r.push(...toutAnalyser(dossier).fiches.filter((f) => g(`${f.nom} ${f.sirets.join(" ")}`)).slice(0, 6).map((f) => ({ cle: `f${f.cle}`, ic: G.camion, titre: f.nom, sous: `Fournisseur, ${euros(f.total)}`, faire: () => aller("fournisseurs", { fournisseur: f.nom }) })));
    r.push(...(dossier.pieces ?? []).filter((p) => g(`${p.nom} ${p.texte}`)).slice(0, 8).map((p) => ({ cle: p.id, ic: G.document, titre: p.nom, sous: nomType(p.type), faire: () => voir(p.id) })));
    r.push(...b.ctx.factures.filter((f) => g(`${f.tiers} ${f.piece} ${f.ecritures[0].libelle} ${euros(-f.montant)}`)).slice(0, 8).map((f) => ({ cle: `e${f.id}`, ic: G.facture, titre: `${f.tiers || f.ecritures[0].libelle}, ${euros(-f.montant)}`, sous: `Dépense du ${date(f.date)}, pièce ${f.piece || "sans numéro"}`, faire: () => aller("postes", { poste: b.postes.find((p) => p.factures.includes(f))?.compte }) })));
    r.push(...b.postes.filter((p) => g(`${p.compte} ${p.nom}`)).slice(0, 5).map((p) => ({ cle: `p${p.compte}`, ic: G.liste, titre: p.nom, sous: `Poste ${p.compte}, ${euros(p.realise)}`, faire: () => aller("postes", { poste: p.compte }) })));
    r.push(...ex.coproprietaires.filter((p) => g(`${p.nom} ${p.lots}`)).slice(0, 5).map((p) => ({ cle: `c${p.id}`, ic: G.gens, titre: p.nom, sous: `Copropriétaire, lot ${p.lots}`, faire: () => aller("coproprietaires") })));
    return r;
  }, [q, b, dossier]);
  const choisir = (x?: Trouve) => { if (x) { fermer(); x.faire(); } };
  return <Dialogue classe="recherche-globale" titre="Que cherchez-vous ?" fermer={fermer}>
    <div className="recherche" style={{ width: "100%" }}><Icone c={G.loupe} /><input data-focus type="search" aria-label="Recherche" placeholder="Un fournisseur, un montant, un mot lu dans une facture…" value={q} onChange={(e) => { setQ(e.target.value); setRang(0); }} onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setRang((r) => Math.max(0, Math.min(l.length - 1, r + (e.key === "ArrowDown" ? 1 : -1)))); } if (e.key === "Enter") { e.preventDefault(); choisir(l[rang]); } }} /></div>
    <div className="menu" style={{ maxHeight: "52vh", overflowY: "auto", padding: "10px 0 0" }}>{l.length ? l.map((x, i) => <button key={x.cle} className={i === rang ? "actif" : ""} onClick={() => choisir(x)}><Icone c={x.ic} /><span className="qui"><span className="fort">{x.titre}</span> <span className="doux petit">{x.sous}</span></span></button>) : <p className="doux" style={{ padding: 12 }}>Rien trouvé dans cet exercice.</p>}</div></Dialogue>;
}

function NouveauDossier({ fermer, creer }: { fermer: () => void; creer: (nom: string, debut: string, fin: string) => void }) {
  const an = +aujourdhui().slice(0, 4) - 1, [nom, setNom] = useState(""), [debut, setDebut] = useState(`${an}-01-01`), [fin, setFin] = useState(`${an}-12-31`);
  const erreur = debut && fin && fin <= debut ? "La fin doit suivre le début." : debut && fin && plusJours(debut, 550) < fin ? "Un exercice dure douze mois, dix-huit au plus pour le premier." : "";
  return <Dialogue titre="Ajouter une copropriété" fermer={fermer}><form onSubmit={(e) => { e.preventDefault(); if (!erreur) creer(nom.trim(), debut, fin); }}>
    <label className="champ"><span>Nom de la copropriété</span><input data-focus required value={nom} onChange={(e) => setNom(e.target.value)} /></label>
    <div className="grille-champs"><label className="champ"><span>Début du dernier exercice</span><input type="date" required value={debut} onChange={(e) => setDebut(e.target.value)} /></label><label className="champ"><span>Fin</span><input type="date" required value={fin} onChange={(e) => setFin(e.target.value)} /></label></div>
    <p className="note-texte">Les autres années se créent toutes seules quand vous déposez leurs comptes.</p>{erreur && <p className="erreur"><Icone c={G.alerte} />{erreur}</p>}
    <footer><span className="pousse" /><button type="button" className="btn" onClick={fermer}>Annuler</button><button className="btn principal" disabled={Boolean(erreur) || !nom.trim()}>Ajouter</button></footer></form></Dialogue>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
export type { Dossier, Exercice };
