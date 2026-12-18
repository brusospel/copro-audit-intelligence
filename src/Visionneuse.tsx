// Montre un document d'origine et ce que l'application y a lu.
import { useEffect, useRef, useState } from "react";
import { nomExercice, toutAnalyser } from "./analyses.ts";
import type { Commun } from "./commun.ts";
import { date, euros } from "./format.ts";
import type { ChampsPiece, Dossier, Piece, TypePiece } from "./modele.ts";
import * as natif from "./natif.ts";
import { ecrireIban, ibanValide, TYPES } from "./pieces.ts";
import { Champ, ChampMontant, Dialogue, G, Icone } from "./ui.tsx";

const PAGES = 40;
export function Visionneuse({ p, dossier, modifierDossier, fermer }: { p: Piece; dossier: Dossier; modifierDossier: Commun["modifierDossier"]; fermer: () => void }) {
  const cadre = useRef<HTMLDivElement>(null), [erreur, setErreur] = useState(""), [texte, setTexte] = useState(false), [pages, setPages] = useState(0), [retirer, setRetirer] = useState(false);
  useEffect(() => {
    let fini = false, detruire = () => {};
    const zone = cadre.current!;
    zone.replaceChildren();
    (async () => {
      const o = await natif.lirePiece(p.id);
      if (fini) return;
      const tete = String.fromCharCode(...o.slice(0, 4));
      if (tete === "%PDF") {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).href;
        const tache = pdfjs.getDocument({ data: o, wasmUrl: new URL("moteurs/", document.baseURI).href });
        detruire = () => void tache.destroy();
        const doc = await tache.promise;
        setPages(doc.numPages);
        for (let n = 1; n <= Math.min(doc.numPages, PAGES) && !fini; n++) {
          const page = await doc.getPage(n), large = Math.min(900, zone.parentElement!.clientWidth - 28), vue = page.getViewport({ scale: (large / page.getViewport({ scale: 1 }).width) * devicePixelRatio }), toile = document.createElement("canvas");
          toile.width = vue.width; toile.height = vue.height; toile.style.width = `${vue.width / devicePixelRatio}px`;
          if (fini) return;
          zone.append(toile);
          await page.render({ canvas: toile, viewport: vue }).promise;
        }
      } else if (/^(\xff\xd8|\x89PNG|BM|GIF8|RIFF)/.test(tete)) {
        const i = new Image(), url = URL.createObjectURL(new Blob([o]));
        detruire = () => URL.revokeObjectURL(url);
        i.src = url; i.alt = p.nom; zone.append(i);
      } else setTexte(true);
    })().catch((e) => { if (!fini) setErreur(e instanceof Error ? e.message : String(e)); });
    return () => { fini = true; detruire(); };
  }, [p.id, p.nom]);

  const changer = (x: Partial<Piece>, m?: string) => modifierDossier((d) => ({ ...d, pieces: d.pieces?.map((y) => (y.id === p.id ? { ...y, ...x } : y)) }), m), champs = (x: Partial<ChampsPiece>) => changer({ champs: { ...p.champs, ...x } }, "Informations du document corrigées.");
  const b = toutAnalyser(dossier).bilans.find((x) => x.ctx.ex.id === p.exerciceId), liees = b ? b.ctx.factures.filter((f) => b.ctx.justificatifs.get(f.id)?.some((q) => q.id === p.id)) : [], candidates = b?.ctx.factures.filter((f) => f.montant < 0 && !liees.includes(f)).sort((x, y) => Math.abs(-x.montant - (p.champs.ttc ?? 0)) - Math.abs(-y.montant - (p.champs.ttc ?? 0))) ?? [];
  return <Dialogue classe="large" titre={p.nom} fermer={fermer}><div className="visionneuse">
    <div className="feuillets">{erreur && <p className="erreur"><Icone c={G.alerte} />{erreur}</p>}<div ref={cadre} style={{ display: "contents" }} />{texte && <pre className="copiable">{p.texte}</pre>}{pages > PAGES && <p>Les {PAGES} premières pages sur {pages}. Ouvrez le document pour voir la suite.</p>}</div>
    <div className="cote pile">
      <button className="btn" onClick={() => void natif.ouvrirPiece(p.id).catch((e) => setErreur(String(e)))}><Icone c={G.ouvrir} />Ouvrir dans Windows</button>
      <label className="champ"><span>Type</span><select value={p.type} onChange={(e) => changer({ type: e.target.value as TypePiece }, "Type du document corrigé.")}>{TYPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <label className="champ"><span>Exercice</span><select value={p.exerciceId} onChange={(e) => changer({ exerciceId: e.target.value, factures: [] }, "Exercice du document corrigé.")}>{dossier.exercices.map((e) => <option key={e.id} value={e.id}>{nomExercice(e)}</option>)}</select></label>
      {(p.type === "facture" || p.type === "contrat") && <><Champ nom="Fournisseur" valeur={p.champs.fournisseur ?? ""} changer={(v) => champs({ fournisseur: v.trim() || undefined })} />
        {p.type === "facture" && <><Champ nom="Numéro" valeur={p.champs.numero ?? ""} changer={(v) => champs({ numero: v.trim() || undefined })} /><Champ nom="Date" type="date" valeur={p.champs.date ?? ""} changer={(v) => champs({ date: v || undefined })} /><ChampMontant nom="Montant TTC" valeur={p.champs.ttc ?? null} changer={(v) => champs({ ttc: v ?? undefined })} /></>}
        <Champ nom="SIRET" valeur={p.champs.siret ?? ""} changer={(v) => champs({ siret: v.replace(/\D/g, "") || undefined })} />
        {p.type === "facture" && <Champ nom="IBAN" aide={p.champs.iban && !ibanValide(p.champs.iban) ? "La clé de contrôle de cet IBAN est fausse." : undefined} valeur={p.champs.iban ? ecrireIban(p.champs.iban) : ""} changer={(v) => champs({ iban: v.replace(/\s/g, "").toUpperCase() || undefined })} />}</>}
      {p.type === "facture" && <div><h3>Dans les comptes</h3>{liees.length ? liees.map((f) => <p key={f.id}>{f.tiers}, {date(f.date)}, {euros(-f.montant)}</p>) : <p className="doux">Pas retrouvée dans les comptes de cet exercice.</p>}
        <label className="champ" style={{ marginTop: 8 }}><span>Relier à la main</span><select value="" onChange={(e) => changer({ factures: e.target.value === "-" ? [] : [e.target.value] }, e.target.value === "-" ? "Lien automatique rétabli." : "Facture reliée.")}><option value="" disabled>Choisir une dépense…</option>{p.factures.length > 0 && <option value="-">Revenir au lien automatique</option>}{candidates.slice(0, 80).map((f) => <option key={f.id} value={f.id}>{euros(-f.montant)}, {f.tiers}, {date(f.date)}</option>)}</select></label></div>}
      <p className="petit doux">Ajouté le {date(p.ajouteLe)}. L'original n'est jamais modifié.</p>
      {retirer ? <div className="encadre"><p>Retirer ce document du dossier ? Les lignes déjà importées restent.</p><div className="actions" style={{ marginTop: 10 }}><button className="btn danger" onClick={() => { modifierDossier((d) => ({ ...d, pieces: d.pieces?.filter((x) => x.id !== p.id) }), `Document retiré : ${p.nom}`); fermer(); }}>Retirer</button><button className="btn" onClick={() => setRetirer(false)}>Garder</button></div></div>
        : <button className="btn danger" onClick={() => setRetirer(true)}><Icone c={G.corbeille} />Retirer du dossier</button>}
    </div></div></Dialogue>;
}
