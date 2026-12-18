/** Morceau de texte d'un PDF : abscisses de début et de fin, ordonnée depuis le haut de la page. */
export interface Bout { x: number; fin: number; y: number; texte: string; /** Lecture incertaine d'un mot scanné. */ doute?: boolean; /** Confiance du moteur, sur 100. */ note?: number }

/** Montant à deux décimales, en fin de texte. */
export const MONTANT = /\d[.,]\d\d$/;

/** Rotation de page, en degrés, qui remet à l'horizontale la majorité du texte. */
export function sensDuTexte(textes: { transform: number[]; signes: number }[], defaut: number): number {
  const poids = new Map<number, number>();
  for (const { transform: [a, b], signes } of textes) { const s = (Math.round(Math.atan2(b, a) / (Math.PI / 2)) * 90 + 360) % 360; poids.set(s, (poids.get(s) ?? 0) + signes); }
  return [...poids].sort((a, b) => b[1] - a[1])[0]?.[0] ?? defaut;
}

interface Cadre { x0: number; y0: number; x1: number; y1: number }
export interface LigneOcr { baseline: Cadre; words: { text: string; confidence: number; bbox: Cadre }[] }

/** Mots reconnus sur une page scannée, ramenés en points, chaque ligne remise à l'horizontale. */
export function enBouts(lignes: LigneOcr[], echelle: number): Bout[] {
  const pente = ({ baseline: b }: LigneOcr) => (b.y1 - b.y0) / (b.x1 - b.x0);
  // Le scan reste un peu de travers : la pente médiane des lignes longues le redresse.
  const pentes = lignes.filter((l) => l.words.length > 2 && l.baseline.x1 - l.baseline.x0 > 300).map(pente).sort((a, b) => a - b);
  const p = pentes[pentes.length >> 1] ?? 0;
  return lignes.flatMap((l) => {
    const b = l.baseline, y = (b.y0 + b.y1) / 2 - (p * (b.x0 + b.x1)) / 2;
    return l.words.reduce<Bout[]>((r, m, i) => {
      // Les restes de filets sont parfois lus comme des barres ou des crochets.
      let texte = m.text.replace(/^[|[\]{}_~]+|[|[\]{}_~]+$/g, "");
      // Une barre juste devant « 476,09 » n'est pas un filet mais le chiffre 1.
      const apres = l.words[i + 1], un = !!apres && /^[|\]!Il]$/.test(m.text) && /^\d{3}[.,]\d\d$/.test(apres.text) && apres.bbox.x0 - m.bbox.x1 < (1.8 * (apres.bbox.x1 - apres.bbox.x0)) / 6;
      if (un) texte = "1";
      // Signe isolé : le tiret d'un libellé se garde ; les lettres accentuées seules sont des restes de bordure tramée.
      if (/^[-–—+]$/.test(texte) && r.length && /\p{L}/u.test(r.at(-1)!.texte) && m.bbox.x0 / echelle - r.at(-1)!.fin < 8) { r.at(-1)!.texte += ` ${texte}`; r.at(-1)!.fin = m.bbox.x1 / echelle; return r; }
      if (!/[\p{L}\d]/u.test(texte) || /^[ËëÊêÈèÉéÄäÍÎÏïÑñÜü]$/.test(texte)) return r;
      texte = texte.replace(/^(-?\d[\d .,]*[.,]\d\d)[:;.'"]$/, "$1");
      const x = m.bbox.x0 / echelle, fin = m.bbox.x1 / echelle, doute = /\d/.test(texte) && (un || m.confidence < 80), p = r.at(-1);
      // « 1 » puis « 234,56 », ou « 787, » puis « 40 » : un seul montant, même quand la police espace beaucoup.
      const milliers = p && /^-?\d{1,3}([ .]\d{3})*$/.test(p.texte) && /^\d{3}([ .]\d{3})*[.,]\d{0,2}$/.test(texte), decimales = p && /\d[.,]$/.test(p.texte) && /^\d\d$/.test(texte);
      if (p && (milliers || decimales) && x - p.fin < (1.8 * (fin - x)) / texte.length) { p.texte += (milliers ? " " : "") + texte; p.fin = fin; p.doute ||= doute; }
      else r.push({ x, fin, y: y / echelle, texte, doute, note: m.confidence });
      return r;
    }, []);
  });
}

/** Compare plusieurs lectures de la même page. Un nombre lu pareil deux fois est sûr ; sinon la majorité l'emporte et la case reste douteuse. */
export function voter(base: Bout[], autres: Bout[][]): Bout[] {
  const net = (b: Bout) => b.texte.replace(/[\s,]/g, (c) => (c === "," ? "." : ""));
  const milieu = (l: number[]) => l.sort((a, b) => a - b)[l.length >> 1] ?? 0;
  const calees = autres.map((l) => {
    // Le redressement décale un peu chaque lecture : on les recale sur les textes uniques qu'elles ont en commun.
    const seul = (x: Bout[]) => new Map(x.filter((b) => x.filter((y) => y.texte === b.texte).length === 1).map((b) => [b.texte, b]));
    const a = seul(base), paires = [...seul(l)].flatMap(([t, b]) => (a.has(t) ? [[a.get(t)!.fin - b.fin, a.get(t)!.y - b.y]] : []));
    const dx = milieu(paires.map((p) => p[0])), dy = milieu(paires.map((p) => p[1]));
    return l.map((b) => ({ ...b, x: b.x + dx, fin: b.fin + dx, y: b.y + dy }));
  });
  const face = (b: Bout, l: Bout[]) => l.filter((o) => Math.abs(o.y - b.y) < 3.5 && Math.min(o.fin, b.fin) - Math.max(o.x, b.x) > 0).sort((o, q) => Math.abs(o.fin - b.fin) + Math.abs(o.y - b.y) - Math.abs(q.fin - b.fin) - Math.abs(q.y - b.y))[0];
  const sortie = base.map((b) => {
    // Même étendue seulement : un mot coupé autrement d'une lecture à l'autre n'est pas un désaccord.
    const vis = calees.map((l) => face(b, l)).filter((o) => o && Math.abs(o.x - b.x) + Math.abs(o.fin - b.fin) < Math.max(5, (b.fin - b.x) * 0.3));
    if (![b, ...vis].some((x) => /\d/.test(x.texte))) return b;
    if (vis.some((v) => net(v) === net(b))) return { ...b, doute: false };
    const accord = vis.length > 1 && net(vis[0]) === net(vis[1]);
    const mieux = accord ? vis[0] : [b, ...vis].reduce((m, v) => ((v.note ?? 0) > (m.note ?? 0) ? v : m));
    return { ...b, texte: mieux.texte, doute: true };
  });
  // Montant manqué par la première lecture : mieux vaut une case douteuse qu'une ligne perdue en silence.
  for (const l of calees) for (const b of l) if (MONTANT.test(b.texte)) {
    // Elle a pu aussi y voir des lettres, « l'étt es » pour « 7 271,25 ».
    for (let o = face(b, sortie); o && !/\d/.test(o.texte) && o.x > b.x - 8 && o.fin < b.fin + 8; o = face(b, sortie)) sortie.splice(sortie.indexOf(o), 1);
    if (!face(b, sortie)) sortie.push({ ...b, doute: true });
  }
  return sortie;
}

/** Virgule perdue à la lecture : « 468406 » dans une colonne de montants à deux décimales devient « 4684,06 », signalé comme douteux. */
export function retablirVirgules(lignes: string[][], doutes: Set<string>) {
  for (let k = Math.max(0, ...lignes.map((l) => l.length)) - 1; k >= 0; k--) {
    const chiffres = lignes.map((l) => l[k] ?? "").filter((c) => /^-?\d[\d .,]*$/.test(c));
    const justes = chiffres.filter((c) => /[.,]\d\d$/.test(c)).length;
    if (justes < 3 || justes < chiffres.length * 0.6) continue;
    lignes.forEach((l, i) => {
      const c = l[k] ?? "";
      if (!/\d/.test(c) || /^-?\d{1,3}([ .]?\d{3})*[.,]\d\d$/.test(c)) return;
      if (/^-?\d[\d ]+\d$/.test(c)) l[k] = `${c.slice(0, -2).trim()},${c.slice(-2)}`;
      // Un titre qui déborde sur la colonne n'est pas un montant.
      if (!/[a-z]{3}/i.test(c)) doutes.add(`${i}:${k}`);
    });
  }
}

/** Reconstruit un tableau depuis la position des mots : les colonnes sont les bandes verticales que les données occupent. `doutes` reçoit les cases incertaines, « ligne:colonne ». */
export function enTableau(pages: Bout[][], doutes = new Set<string>()): string[][] {
  const lignes: Bout[][] = [];
  for (const page of pages) {
    let courante: Bout[] = [], y = -1e9;
    for (const b of page.filter((b) => b.texte.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
      if (b.y - y > 3) { courante = []; lignes.push(courante); y = b.y; }
      courante.push(b);
    }
  }
  // Les mots séparés d'une simple espace appartiennent à la même cellule.
  const cellules = lignes.map((l) => l.sort((a, b) => a.x - b.x).reduce<Bout[]>((r, b) => {
    const p = r.at(-1);
    if (p && b.x - p.fin < 4.5) { p.texte += (b.x - p.fin > 0.8 ? " " : "") + b.texte; p.fin = Math.max(p.fin, b.fin); p.doute ||= b.doute; } else r.push({ ...b });
    return r;
  }, []));
  const texte = (b: Bout) => b.texte.replace(/\s+/g, " ").trim();
  // Les lignes qui portent un montant fixent les colonnes ; titres et paragraphes les brouilleraient.
  const donnees = cellules.filter((l) => l.length >= 3 && l.some((b) => /\d[.,]\d\d\s*(€|[-CD])?$/.test(texte(b))));
  if (donnees.length < 2) return cellules.map((l, n) => l.map((b, i) => { if (b.doute) doutes.add(`${n}:${i}`); return texte(b); }));
  const couverture = new Uint32Array(5000);
  for (const l of donnees) for (const b of l) for (let x = Math.max(0, Math.floor(b.x)); x < Math.min(4999, Math.ceil(b.fin)); x++) couverture[x]++;
  const seuil = Math.floor(donnees.length * 0.02);
  const bandes: [number, number][] = [];
  let debut = -1;
  for (let x = 0; x < 5000; x++) {
    if (couverture[x] > seuil) { if (debut < 0) debut = x; } else if (debut >= 0) { bandes.push([debut, x]); debut = -1; }
  }
  return cellules.map((l, n) => {
    const r = bandes.map(() => "");
    for (const b of l) {
      let i = 0, mieux = -Infinity;
      bandes.forEach(([d, f], k) => { const commun = Math.min(f, b.fin) - Math.max(d, b.x); if (commun > mieux) { mieux = commun; i = k; } });
      r[i] = `${r[i]} ${texte(b)}`.trim();
      if (b.doute) doutes.add(`${n}:${i}`);
    }
    return r;
  });
}
