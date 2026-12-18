// Les contrôles faits ou à faire, les obligations du syndic, et les textes de loi.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Cible, Commun } from "./commun.ts";
import { aTraiter, FAMILLES, questionsPour, REPONSES } from "./controles.ts";
import { adresse, chercher, chargerDroit, EN_CLAIR, nomRef, numeroArticle, refDe, TEXTES, THEMES, type Article, type Droit } from "./droit.ts";
import { date, pluriel, sansAccent } from "./format.ts";
import * as natif from "./natif.ts";
import { Choix, G, Icone, Recherche, Rien } from "./ui.tsx";

/* ======================================================= Obligations et liste des contrôles */
export function PageControles({ b, ex, modifier, aller }: Commun) {
  const questions = questionsPour(b.ctx.dossier, ex), faites = questions.filter((q) => ex.reponses[q.id]).length;
  const autres = b.controles.filter((c) => c.controle.famille !== "gouvernance");
  const nomEtat = { ok: "Conforme", constat: "", impossible: "Non vérifié" };
  return <>
    <section className="carte"><div className="titre-carte"><h2>Obligations du syndic</h2><span className="doux">{faites} sur {questions.length} réponses</span></div>
      <p className="note-texte">Ces points ne se lisent pas dans les comptes. Une réponse « Non » crée une anomalie avec le texte de loi correspondant.</p>
      {questions.map((q) => <div className="question" key={q.id}><div><div className="fort">{q.question}</div><div className="doux">{q.aide} <button className="lien" onClick={() => aller("droit", { article: q.refs[0] })}>{nomRef(q.refs[0])}</button></div></div>
        <Choix nom={q.id} options={REPONSES} valeur={ex.reponses[q.id]} changer={(v) => modifier({ reponses: { ...ex.reponses, [q.id]: v } })} /></div>)}
    </section>
    <section className="carte"><h2>Contrôles automatiques</h2>
      {FAMILLES.filter(([f]) => f !== "gouvernance").map(([f, nom]) => <div key={f} style={{ marginTop: 14 }}><h3 className="doux">{nom}</h3><ul className="lignes">{autres.filter((c) => c.controle.famille === f).map((c) => (
        <li key={c.controle.code}><div className="rang"><span className={`etat ${c.etat === "ok" ? "ok" : c.etat === "constat" ? "alerte" : "neutre"}`}><Icone c={c.etat === "ok" ? G.coche : c.etat === "constat" ? G.alerte : G.question} /></span>
          <span className="qui">{c.controle.nom}{c.manque && <><br /><span className="doux petit">{c.manque}</span></>}</span>
          {c.etat === "constat" ? <button className="lien" onClick={() => aller("anomalies", { famille: f, constat: b.constats.find((k) => k.code === c.controle.code && aTraiter(ex, k))?.id })}>{pluriel(c.nombre, "anomalie")}</button> : <span className="doux">{nomEtat[c.etat]}</span>}</div></li>))}</ul></div>)}
    </section>
  </>;
}

/* ======================================================= Base juridique */
export function PageDroit({ cible }: { cible: Cible }) {
  const [droit, setDroit] = useState<Droit | null>(null), [erreur, setErreur] = useState(""), [q, setQ] = useState(""), [texte, setTexte] = useState(""), [choix, setChoix] = useState(cible.article ?? "L65-14-1");
  const actif = useRef<HTMLButtonElement>(null), lecture = useRef<HTMLElement>(null);
  useEffect(() => { chargerDroit().then(setDroit).catch(() => setErreur("La base juridique n’a pas pu être ouverte. Réinstallez l’application.")); }, []);
  useEffect(() => { if (cible.article) { setChoix(cible.article); setQ(""); setTexte(""); } }, [cible]);
  useEffect(() => { lecture.current?.scrollTo(0, 0); }, [choix]);
  useEffect(() => { if (droit) actif.current?.scrollIntoView({ block: "nearest" }); }, [droit, choix]);
  const parRef = useMemo(() => new Map(droit?.articles.map((a) => [refDe(a), a])), [droit]);
  const resultats = useMemo(() => (droit && (q.trim() || texte) ? chercher(droit, q, texte) : null), [droit, q, texte]);
  if (erreur) return <div className="carte"><Rien titre="Base juridique indisponible"><p>{erreur}</p></Rien></div>;
  if (!droit) return null;
  const a = parRef.get(choix);
  const bouton = (x: Article) => { const r = refDe(x); return (
    <button key={r} ref={r === choix ? actif : undefined} className={r === choix ? "actif" : ""} aria-current={r === choix} onClick={() => setChoix(r)}><span className="qui"><span className="fort">{nomRef(r)}</span><br /><span className="doux petit">{EN_CLAIR[r] ?? x.texte.slice(0, 110)}</span></span></button>); };
  return <>
    <div className="filtres"><Recherche valeur={q} changer={setQ} texte="Mot ou numéro d'article" />
      <select className="seul" aria-label="Texte" value={texte} onChange={(e) => setTexte(e.target.value)}><option value="">Tous les textes</option>{TEXTES.map(([p, n]) => <option key={p} value={p}>{n}</option>)}</select>
      <span className="pousse" /><span className="doux">{droit.articles.length} articles, en vigueur au {date(droit.date)}</span></div>
    <div className="volets">
      <div className="carte menu">{resultats ? (resultats.length ? <><h3>{pluriel(resultats.length, "article")}</h3>{resultats.slice(0, 150).map(bouton)}</> : <Rien titre="Aucun article trouvé"><p>Essayez un autre mot.</p></Rien>)
        : THEMES.map(([nom, refs]) => <section key={nom}><h3>{nom}</h3>{refs.flatMap((r) => parRef.get(r) ?? []).map(bouton)}</section>)}</div>
      {a && <article className="carte detail" ref={lecture}>
        <div><div className="haut doux">{a.section.split(" > ").at(-1)}</div><h2>{nomRef(choix)}</h2><span className="doux">En vigueur depuis le {date(a.debut)}</span></div>
        {EN_CLAIR[choix] && <div className="encadre"><h3>En clair</h3><p>{EN_CLAIR[choix]}</p></div>}
        <div className="article copiable"><Surligne texte={a.texte} q={q} /></div>
        <button className="btn" onClick={() => natif.ouvrirSite(adresse(a)).catch(() => {})}><Icone c={G.ouvrir} />Voir l'{numeroArticle(a.num)} sur Légifrance</button>
      </article>}
    </div>
  </>;
}
/** Surligne les mots cherchés, sans tenir compte des accents. */
function Surligne({ texte, q }: { texte: string; q: string }) {
  const mots = sansAccent(q).split(/\s+/).filter((m) => m.length > 2);
  if (!mots.length) return <>{texte}</>;
  return <>{texte.split(/([\p{L}\d]+)/u).map((s, i) => (i % 2 && mots.some((m) => sansAccent(s).startsWith(m)) ? <mark key={i}>{s}</mark> : s))}</>;
}
