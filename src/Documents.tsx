// Import des documents : lecture, classement automatique, vérification des tableaux, puis bibliothèque.
import { useContext, useMemo, useRef, useState } from "react";
import { nomExercice, toutAnalyser } from "./analyses.ts";
import type { Cible, Commun } from "./commun.ts";
import { aujourdhui, date, euros, jours, pluriel, sansAccent } from "./format.ts";
import { lireDocument, type Feuille } from "./fichiers.ts";
import { ajouterPieces, exerciceDe, horsExercice, ranger, typeDe, type Dates, type Ou } from "./importer.ts";
import { convertir, devinerNature, devinerRoles, ROLES, type Nature, type Role } from "./lecture.ts";
import type { Coproprietaire, CompteBancaire, Ecriture, Exercice, LigneBalance, LigneBudget, Mouvement, Piece, TypePiece } from "./modele.ts";
import * as natif from "./natif.ts";
import { CHIFFRES, classer, empreinteFichier, lireChamps, nomType, TYPES } from "./pieces.ts";
import { rolesAnnexe, type Periode } from "./sections.ts";
import { ChampMontant, Choix, Dialogue, G, Icone, Liste, Recherche, Tableau, Voir } from "./ui.tsx";

const NATURES: [Nature, string][] = [["ecritures", "Comptes du syndic"], ["banque", "Relevé de banque"], ["budget", "Budget voté"], ["coproprietaires", "Copropriétaires"], ["balance", "Balance"]];
const AIDES: Record<Nature, string> = {
  ecritures: "Grand livre de préférence, sinon relevé des dépenses.", banque: "Compte courant et fonds de travaux, toute l'année.", budget: "Annexe 2 des comptes.", coproprietaires: "Nom, lots, tantièmes et solde dû.", balance: "Pour vérifier le grand livre.",
};
const NATURE_DE: Partial<Record<TypePiece, Nature>> = { "grand-livre": "ecritures", "journal-achats": "ecritures", "journal-banque": "ecritures", releve: "banque", budget: "budget", decompte: "coproprietaires", balance: "balance" };
const effacer: Record<Nature, Partial<Exercice>> = { ecritures: { ecritures: [] }, banque: { mouvements: [], liens: [], delies: [], valides: [] }, budget: { budget: [] }, coproprietaires: { coproprietaires: [] }, balance: { balance: [] } };
interface Attente { f: Feuille; piece: Piece; nature?: Nature }

export function Documents(c: Commun & { cible: Cible }) {
  const { ex, dossier, modifier, modifierDossier, cible } = c, voir = useContext(Voir), choix = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<Attente[]>([]), [erreurs, setErreurs] = useState<string[]>([]), [survol, setSurvol] = useState(false), [lecture, setLecture] = useState(""), [vider, setVider] = useState<Nature | null>(null);
  const [q, setQ] = useState(cible.q ?? ""), [type, setType] = useState(""), [quand, setQuand] = useState("");
  const nombre: Record<Nature, number> = { ecritures: ex.ecritures.length, banque: ex.mouvements.length, budget: ex.budget.length, coproprietaires: ex.coproprietaires.length, balance: ex.balance.length };

  const ouvrir = async (l: FileList | null) => {
    if (!l?.length || lecture) return;
    setErreurs([]);
    const fichiers = [...l], attente: Attente[] = [], rangees: Piece[] = [], ratees: string[] = [], connus = toutAnalyser(dossier).fiches.map((f) => f.nom);
    for (const [k, f] of fichiers.entries()) try {
      const rang = fichiers.length > 1 ? ` (${k + 1} sur ${fichiers.length})` : "";
      setLecture(`Lecture de ${f.name}${rang}`);
      const o = await lireDocument(f, (n, total) => setLecture(`Lecture du scan ${f.name} : ${pluriel(n, "page")} sur ${total}${rang}`));
      const id = await empreinteFichier(o.octets), utiles = o.feuilles.filter((x) => x.lignes.length > 1), devine = classer(o.texte, f.name).type, tableur = !o.texte.startsWith("%") && /\.(xlsx|xlsm|xls|csv|tsv|txt|ofx|qif)$/i.test(f.name);
      const chiffres = utiles.length > 0 && (CHIFFRES.has(devine) || utiles.some((x) => x.nature) || (tableur && devine === "autre"));
      await natif.deposer(id, f.name, o.octets);
      const champs = devine === "facture" || devine === "contrat" ? lireChamps(o.texte, connus, [dossier.copro.syndic, dossier.copro.nom]) : {};
      const cite = champs.date ? exerciceDe(dossier, champs.date) : undefined;
      const piece: Piece = { id, nom: f.name, type: devine, taille: o.octets.length, ajouteLe: aujourdhui(), exerciceId: (cite ?? ex).id, texte: o.texte.slice(0, 20000), champs, factures: [] };
      if (chiffres) attente.push(...utiles.map((x) => ({ piece, nature: x.nature ?? (utiles.length === 1 ? NATURE_DE[devine] : undefined), f: { ...x, nom: utiles.length > 1 && !x.nom.includes(f.name) ? `${f.name}, ${x.nom}` : x.nom.includes(f.name) ? x.nom : f.name } })));
      else {
        rangees.push(piece);
        if (CHIFFRES.has(devine)) ratees.push(`${f.name} est rangé, mais ses chiffres n'ont pas pu être lus : ${o.erreur ?? "aucun tableau trouvé."}`);
      }
    } catch (e) { ratees.push(`${f.name} : ${e instanceof Error ? e.message : "fichier illisible."}`); }
    if (rangees.length) {
      const deja = new Set(dossier.pieces?.map((p) => p.id)), neuves = rangees.filter((p) => !deja.has(p.id)).length, types = [...new Set(rangees.map((p) => p.type))];
      modifierDossier((d) => ajouterPieces(d, rangees), neuves ? `${pluriel(neuves, "document rangé", "documents rangés")} : ${types.map((t) => `${rangees.filter((p) => p.type === t).length} ${nomType(t).toLowerCase()}`).join(", ")}.` : "Ces documents étaient déjà dans le dossier.");
    }
    setFile(attente); setErreurs(ratees); setLecture("");
    if (choix.current) choix.current.value = "";
  };
  const compte = (id: string, p: Partial<CompteBancaire>) => modifier({ comptesBancaires: ex.comptesBancaires.map((x) => (x.id === id ? { ...x, ...p } : x)) }), mots = sansAccent(q).split(/\s+/).filter(Boolean);
  const pieces = (dossier.pieces ?? []).filter((p) => (!type || p.type === type) && (!quand || p.exerciceId === quand) && mots.every((m) => sansAccent(`${p.nom} ${p.champs.fournisseur ?? ""} ${p.champs.numero ?? ""} ${p.texte}`).includes(m)));
  const reliees = useMemo(() => new Set(toutAnalyser(dossier).bilans.flatMap((b) => [...b.ctx.justificatifs.values()].flat().map((p) => p.id))), [dossier]);

  return <>
    <div className={`depot ${survol ? "survole" : ""} ${lecture ? "lit" : ""}`} onDragOver={(e) => { e.preventDefault(); setSurvol(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSurvol(false); }} onDrop={(e) => { e.preventDefault(); setSurvol(false); void ouvrir(e.dataTransfer.files); }}>
      <svg className="boite" viewBox="0 0 128 104" aria-hidden="true"><g className="feuille"><rect x="38" y="4" width="52" height="58" rx="5" /><path d="M48 18h32M48 28h32M48 38h20" /></g><rect className="corps" x="14" y="44" width="100" height="56" rx="12" /><rect className="fente" x="32" y="52" width="64" height="7" rx="3.5" /></svg>
      <h2 aria-live="polite">{lecture || "Glissez vos documents dans la boîte aux lettres"}</h2>
      <p className="doux">PDF, scans et photos, Excel (.xlsx et .xls), CSV, OFX, QIF. Plusieurs fichiers et plusieurs années à la fois. Rien ne quitte cet ordinateur.</p>
      <input ref={choix} type="file" multiple hidden accept=".pdf,.xlsx,.xlsm,.xls,.csv,.txt,.tsv,.ofx,.qif,.jpg,.jpeg,.png,.webp,.bmp" onChange={(e) => void ouvrir(e.target.files)} />
      <button className="btn principal" style={{ marginTop: 10 }} disabled={!!lecture} onClick={() => choix.current?.click()}>Choisir des fichiers</button>
    </div>
    {erreurs.map((e) => <p className="erreur" role="alert" key={e}><Icone c={G.alerte} />{e}</p>)}
    <div className="sources">{NATURES.map(([n, nom]) => <div className="carte source" key={n}><h3>{nom}</h3><span className="chiffre num">{nombre[n].toLocaleString("fr-FR")}<span className="doux petit"> {nombre[n] > 1 ? "lignes" : "ligne"}</span></span><p className="doux petit">{AIDES[n]}</p>{nombre[n] > 0 && <button className="lien" onClick={() => setVider(n)}>Vider</button>}</div>)}</div>
    <div className="filtres"><h2>Documents du dossier</h2><span className="pousse" /><Recherche valeur={q} changer={setQ} texte="Chercher dans les documents" /><Liste nom="Type" valeur={type} changer={setType} options={[["", "Tous les types"], ...TYPES]} /><Liste nom="Exercice" valeur={quand} changer={setQuand} options={[["", "Tous les exercices"], ...dossier.exercices.map((e): [string, string] => [e.id, nomExercice(e)])]} /></div>
    <Tableau lignes={pieces} cle={(p) => p.id} clic={(p) => voir(p.id)} max={100} vide={dossier.pieces?.length ? "Aucun document ne correspond." : "Aucun document pour l'instant. Déposez aussi les factures : elles servent de preuves."} colonnes={[
      { nom: "Document", val: (p) => p.nom, rendu: (p) => <span className="fort">{p.nom}</span> }, { nom: "Type", val: (p) => nomType(p.type) }, { nom: "Exercice", val: (p) => { const e = dossier.exercices.find((x) => x.id === p.exerciceId); return e ? nomExercice(e) : ""; } }, { nom: "Fournisseur", val: (p) => p.champs.fournisseur },
      { nom: "Date", val: (p) => p.champs.date, rendu: (p) => date(p.champs.date ?? "") }, { nom: "Montant", d: true, val: (p) => p.champs.ttc, rendu: (p) => (p.champs.ttc ? euros(p.champs.ttc) : "") }, { nom: "Dans les comptes", val: (p) => (p.type !== "facture" ? "" : reliees.has(p.id) ? "Retrouvée" : "Non trouvée"), rendu: (p) => (p.type !== "facture" ? "" : reliees.has(p.id) ? <span className="badge ok">Retrouvée</span> : <span className="badge attention">Non trouvée</span>) }]} />
    <section className="carte"><h2>Soldes des relevés</h2><p className="note-texte" style={{ marginBottom: 14 }}>Ils servent à vérifier qu'aucun relevé ne manque et que la banque confirme les comptes à la clôture.</p>
      <div className="colonnes">{ex.comptesBancaires.map((x) => <div key={x.id} className="pile"><h3>{x.nom}</h3><div className="grille-champs"><ChampMontant nom={`Solde au ${date(ex.debut)}`} valeur={x.ouverture} changer={(v) => compte(x.id, { ouverture: v })} /><ChampMontant nom={`Solde au ${date(ex.fin)}`} valeur={x.cloture} changer={(v) => compte(x.id, { cloture: v })} /></div></div>)}</div></section>
    {file[0] && <Import key={file[0].f.nom + file.length} a={file[0]} reste={file.length - 1} {...c} suivant={() => setFile((l) => l.slice(1))} />}
    {vider && <Dialogue titre={`Vider : ${NATURES.find(([n]) => n === vider)![1].toLowerCase()} ?`} fermer={() => setVider(null)}><p>{pluriel(nombre[vider], "ligne sera retirée", "lignes seront retirées")} de cet exercice. Les documents d'origine restent dans le dossier.</p>
      <footer><span className="pousse" /><button className="btn" onClick={() => setVider(null)}>Annuler</button><button className="btn danger" onClick={() => { modifier(effacer[vider], "Lignes retirées."); setVider(null); }}>Vider</button></footer></Dialogue>}
  </>;
}

/** Vérification avant import : nature du document, exercice, rôle de chaque colonne, lignes écartées. */
function Import({ a: { f, piece, nature: prevue }, reste, ex, dossier, modifierDossier, suivant }: Commun & { a: Attente; reste: number; suivant: () => void }) {
  const colonnes = (n: Nature, p: Periode) => (f.annexe && n === "budget" && rolesAnnexe(f.lignes, f.periode, p)) || devinerRoles(f.lignes, n);
  const connu = f.periode && dossier.exercices.find((e) => e.debut === f.periode!.debut && e.fin === f.periode!.fin), nouveau: Dates | null = f.periode && !connu ? { debut: f.periode.debut, fin: f.periode.fin } : null;
  const [nature, setNature] = useState<Nature>(() => f.nature ?? prevue ?? devinerNature(f.lignes, f.nom)), [compteId, setCompteId] = useState(() => (/livret|travaux|epargne/i.test(sansAccent(f.nom)) ? "travaux" : "courant")), [remplacer, setRemplacer] = useState<"ajouter" | "remplacer">("ajouter"), [voir, setVoir] = useState(false);
  const datee = nature === "ecritures" || nature === "banque", [ouTexte, setOu] = useState<string | null>(null);
  const [analyse, setAnalyse] = useState(() => colonnes(nature, connu ?? nouveau ?? ex));
  const periode = connu ?? nouveau ?? ex, r = useMemo(() => convertir(f.lignes, analyse, nature, periode, compteId), [f, analyse, nature, periode.debut, periode.fin, compteId]);
  const dates = datee ? (r.lignes as (Ecriture | Mouvement)[]).map((l) => l.date).sort() : [], debords = horsExercice(r, ex);
  // Par défaut : la période imprimée sur le document, sinon les dates de ses lignes, sinon l'exercice ouvert.
  const ouCle = ouTexte ?? (connu ? connu.id : nouveau ? "nouveau" : datee && debords > 0.02 ? "dates" : ex.id), ou: Ou = ouCle === "dates" ? "dates" : ouCle === "nouveau" ? nouveau! : { id: ouCle };
  const cible = ouCle === "dates" || ouCle === "nouveau" ? null : dossier.exercices.find((e) => e.id === ouCle)!;
  const anciens = !cible ? 0 : nature === "banque" ? cible.mouvements.filter((m) => m.compteId === compteId).length : cible[nature].length, largeur = analyse.roles.length, n = r.lignes.length;
  const role = (i: number, v: Role) => setAnalyse({ ...analyse, roles: analyse.roles.map((x, k) => (k === i ? v : x === v && v !== "libelle" ? "" : x)) });
  const E = r.lignes as Ecriture[], M = r.lignes as Mouvement[], B = r.lignes as LigneBudget[], P = r.lignes as Coproprietaire[], S = r.lignes as LigneBalance[], total = <T,>(l: T[], g: (x: T) => number) => l.reduce((s, x) => s + g(x), 0);
  const somme = { ecritures: () => `Débit ${euros(total(E, (e) => e.debit))}, crédit ${euros(total(E, (e) => e.credit))}`, banque: () => `Entrées ${euros(total(M, (m) => Math.max(0, m.montant)))}, sorties ${euros(total(M, (m) => Math.max(0, -m.montant)))}`, budget: () => `Total ${euros(total(B, (l) => l.montant))}`,
    coproprietaires: () => (P.some((p) => p.tantiemes) ? `${total(P, (p) => p.tantiemes).toLocaleString("fr-FR")} tantièmes` : `Solde dû ${euros(total(P, (p) => Math.max(0, p.solde ?? 0)))}`), balance: () => `Soldes débiteurs ${euros(total(S, (l) => Math.max(0, l.solde)))}, créditeurs ${euros(total(S, (l) => Math.max(0, -l.solde)))}` }[nature]();

  // Sur un relevé scanné, les soldes imprimés prouvent que chaque montant a été bien lu.
  // Le signe d'un solde débiteur n'est pas toujours imprimé de la même façon : on compare les valeurs.
  const ecart = f.scan && nature === "banque" && n && r.ouverture !== null && r.cloture !== null ? Math.abs(r.ouverture + total(M, (m) => m.montant)) - Math.abs(r.cloture) : null;
  // Seules comptent les cases douteuses des lignes et des colonnes importées, pas celles des en-têtes et pieds de page.
  const ecartees = useMemo(() => new Set(r.ignorees.map((x) => x.numero - 1)), [r]), doutes = new Set([...(f.scan?.doutes ?? [])].filter((d) => { const [i, k] = d.split(":").map(Number); return i > analyse.entete && !ecartees.has(i) && analyse.roles[k]; }));
  // Sur un scan, l'aperçu saute le papier à en-tête et les pieds de page : ils restent visibles dans les lignes écartées.
  const apercu = f.lignes.map((_, k) => k).filter((k) => !f.scan || !n || k === analyse.entete || !ecartees.has(k)).slice(0, f.scan ? 2000 : 60), perdues = f.scan ? r.ignorees.filter((x) => /^(Montant absent|Date absente)/.test(x.raison)).length : 0;
  // Sur un scan, retrouver un total imprimé prouve la lecture de toute la colonne.
  const sommes = nature === "ecritures" ? [total(E, (e) => e.debit - e.credit)] : nature === "budget" ? [total(B, (l) => l.montant)] : nature === "coproprietaires" ? [1, -1].map((g) => total(P, (p) => Math.max(0, g * (p.solde ?? 0)))) : [];
  const verifie = f.scan && n > 2 && sommes.length && r.totaux.length ? sommes.every((s) => r.totaux.some((t) => Math.abs(t) === Math.abs(s))) : null, alerte = doutes.size > 0 || !!ecart || perdues > 0 || verifie === false;

  const importer = () => {
    const x = ranger(dossier, { nature, r, compteId, remplacer: remplacer === "remplacer", ou, source: piece.id, ouvert: ex }), ids = x.ids, principal = ids.includes(ex.id) ? ex.id : ids.map((i) => x.dossier.exercices.find((e) => e.id === i)!).sort((a, b) => (a.fin < b.fin ? 1 : -1))[0].id;
    const type = CHIFFRES.has(piece.type) && NATURE_DE[piece.type] === nature ? piece.type : piece.type === "pv" ? "pv" : typeDe(nature);
    modifierDossier(() => ajouterPieces(x.dossier, [{ ...piece, type, exerciceId: principal }]), `${pluriel(x.ajoutees, "ligne importée", "lignes importées")}${n > x.ajoutees ? `, ${n - x.ajoutees} déjà présentes` : ""}${x.crees.length ? `. Créé : ${x.crees.map(nomExercice).join(", ")}` : ""}.`, principal);
    suivant();
  };
  return <Dialogue classe="large" titre={`Vérifier : ${f.nom}`} fermer={suivant}><div className="pile">
    <div className="filtres"><Choix nom="Nature du document" options={NATURES} valeur={nature} changer={(x) => { setNature(x); setAnalyse(colonnes(x, periode)); }} />
      {nature === "banque" && <Liste nom="Compte bancaire" valeur={compteId} changer={setCompteId} options={ex.comptesBancaires.map((x): [string, string] => [x.id, x.nom])} />}
      <Liste nom="Exercice" valeur={ouCle} changer={setOu} options={[...(datee ? [["dates", "Répartir selon les dates"] as [string, string]] : []), ...(nouveau ? [["nouveau", `Créer ${nomExercice(nouveau as Exercice).replace(/^E/, "l'e")}`] as [string, string]] : []), ...dossier.exercices.map((e): [string, string] => [e.id, nomExercice(e)])]} /></div>
    <p className="doux">Le rôle de chaque colonne a été deviné d'après le contenu. Corrigez-le si besoin.</p>
    {f.scan && <p className={alerte ? "erreur" : "note-texte"}>{alerte && <Icone c={G.alerte} />}<span>Document scanné : comparez les montants et les dates avec l'original.
      {doutes.size > 0 && ` ${pluriel(doutes.size, "case douteuse est surlignée", "cases douteuses sont surlignées")} ci-dessous.`}{!!ecart && ` Il y a ${euros(Math.abs(ecart))} d'écart entre les mouvements lus et les soldes imprimés : un montant est mal lu ou manque.`}
      {perdues > 0 && ` ${pluriel(perdues, "ligne illisible ne sera pas importée", "lignes illisibles ne seront pas importées")} : voyez les lignes écartées.`}{verifie === false && ` La somme des lignes lues (${sommes.map(euros).join(" et ")}) ne correspond à aucun total imprimé : un montant est peut-être mal lu.`}</span></p>}
    {ecart === 0 && <p className="verifie"><Icone c={G.coche} />Lecture vérifiée : les mouvements lus expliquent exactement l'écart entre les deux soldes imprimés.</p>}
    {verifie === true && <p className="verifie"><Icone c={G.coche} />Lecture vérifiée : la somme des lignes est égale au total imprimé, {sommes.map(euros).join(" et ")}.</p>}
    <div className="apercu"><table><thead><tr>{Array.from({ length: largeur }, (_, i) => <th key={i}><select aria-label={`Rôle de la colonne ${i + 1}`} value={analyse.roles[i]} onChange={(e) => role(i, e.target.value as Role)}><option value="">Ignorer</option>{ROLES[nature].map(([k, nom]) => <option key={k} value={k}>{nom}</option>)}</select></th>)}</tr></thead>
      <tbody>{apercu.map((k) => [k, f.lignes[k]] as const).map(([k, l]) => <tr key={k} className={k <= analyse.entete ? "entete" : ""}>{Array.from({ length: largeur }, (_, i) => <td key={i} title={l[i]} className={doutes.has(`${k}:${i}`) ? "douteux" : undefined}>{l[i]}</td>)}</tr>)}</tbody></table></div>
    {n ? <p><b>{pluriel(n, "ligne lue", "lignes lues")}.</b> {somme}.{dates.length > 0 && ` Du ${date(dates[0])} au ${date(dates.at(-1)!)}.`}</p> : <p className="erreur"><Icone c={G.alerte} />Aucune ligne lisible. Corrigez le rôle des colonnes ci-dessus.</p>}
    {cible && dates.length > 0 && horsExercice(r, cible) > 0.5 && <p className="erreur"><Icone c={G.alerte} />La plupart des dates sont hors de l'exercice choisi. « Répartir selon les dates » les range au bon endroit.</p>}
    {ouCle === "dates" && dates.length > 0 && jours(dates[0], dates.at(-1)!) > 4000 && <p className="erreur"><Icone c={G.alerte} />Les dates couvrent plus de dix ans : l'une d'elles est peut-être mal lue.</p>}
    {r.ignorees.length > 0 && <div><button className="lien" aria-expanded={voir} onClick={() => setVoir(!voir)}>{pluriel(r.ignorees.length, "ligne écartée", "lignes écartées")}</button>
      {voir && <div className="apercu" style={{ marginTop: 8, maxHeight: 180 }}><table><tbody>{r.ignorees.slice(0, 300).map((x) => <tr key={x.numero}><td className="d">{x.numero}</td><td>{x.raison}</td><td title={x.texte}>{x.texte}</td></tr>)}</tbody></table></div>}</div>}
    {anciens > 0 && <Choix nom="Lignes déjà importées" options={[["ajouter", `Ajouter aux ${anciens} lignes présentes`], ["remplacer", "Les remplacer"]]} valeur={remplacer} changer={setRemplacer} />}
  </div><footer>{reste > 0 && <span className="doux">Encore {pluriel(reste, "tableau", "tableaux")}</span>}<span className="pousse" /><button className="btn" onClick={suivant}>{reste ? "Passer" : "Annuler"}</button><button className="btn principal" disabled={!n} onClick={importer}>Importer</button></footer></Dialogue>;
}
