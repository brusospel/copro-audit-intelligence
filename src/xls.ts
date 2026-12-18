// Lecture des anciens classeurs Excel (.xls, BIFF8) : conteneur OLE, puis enregistrements des feuilles.
export interface FeuilleXls { nom: string; lignes: string[][] }

/** Extrait le flux « Workbook » du conteneur. */
function flux(o: Uint8Array): Uint8Array {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength), u32 = (p: number) => v.getUint32(p, true), u16 = (p: number) => v.getUint16(p, true);
  const taille = 1 << u16(30), mini = 1 << u16(32), debut = (n: number) => (n + 1) * taille, max = Math.ceil(o.length / taille);
  const fatSecteurs: number[] = [];
  for (let i = 0; i < 109; i++) { const n = u32(76 + 4 * i); if (n < 0xfffffffa) fatSecteurs.push(n); }
  for (let s = u32(68), k = 0; s < 0xfffffffa && k < max; k++) {
    for (let i = 0; i < taille / 4 - 1; i++) { const n = u32(debut(s) + 4 * i); if (n < 0xfffffffa) fatSecteurs.push(n); }
    s = u32(debut(s) + taille - 4);
  }
  const fat = fatSecteurs.flatMap((s) => Array.from({ length: taille / 4 }, (_, i) => u32(debut(s) + 4 * i)));
  const lire = (s: number) => {
    const bouts: Uint8Array[] = [];
    for (let k = 0; s < 0xfffffffa && k < max; k++, s = fat[s] ?? 0xfffffffe) bouts.push(o.subarray(debut(s), debut(s) + taille));
    const r = new Uint8Array(bouts.reduce((n, b) => n + b.length, 0));
    bouts.reduce((p, b) => { r.set(b, p); return p + b.length; }, 0);
    return r;
  };
  const dossier = lire(u32(48)), d = new DataView(dossier.buffer);
  const entrees = Array.from({ length: Math.floor(dossier.length / 128) }, (_, i) => {
    const p = i * 128, n = Math.max(0, d.getUint16(p + 64, true) / 2 - 1);
    return { nom: String.fromCharCode(...Array.from({ length: Math.min(n, 31) }, (_, k) => d.getUint16(p + 2 * k, true))), debut: d.getUint32(p + 116, true), taille: d.getUint32(p + 120, true), type: dossier[p + 66] };
  });
  const livre = entrees.find((e) => e.type === 2 && /^(workbook|book)$/i.test(e.nom)), racine = entrees.find((e) => e.type === 5);
  if (!livre || !racine) throw new Error("Ce fichier n'est pas un classeur Excel lisible.");
  if (livre.taille >= u32(56)) return lire(livre.debut).subarray(0, livre.taille);
  // Petit classeur : il est rangé dans le mini-flux.
  const petits = lire(racine.debut), table = lire(u32(60)), t = new DataView(table.buffer), r = new Uint8Array(Math.ceil(livre.taille / mini) * mini);
  for (let s = livre.debut, p = 0; s < 0xfffffffa && p < r.length; p += mini, s = t.getUint32(4 * s, true)) r.set(petits.subarray(s * mini, (s + 1) * mini), p);
  return r.subarray(0, livre.taille);
}

/** Texte partagé : une chaîne peut être coupée entre deux enregistrements, la suite reprend alors avec un octet d'options. */
function chaines(bouts: Uint8Array[]): string[] {
  let b = 0, p = 8;
  const suivant = () => { while (b < bouts.length - 1 && p >= bouts[b].length) { p -= bouts[b].length; b++; } };
  const octet = () => { suivant(); return bouts[b][p++] ?? 0; };
  const u16 = () => octet() | (octet() << 8), u32 = () => u16() + u16() * 65536;
  const n = new DataView(bouts[0].buffer, bouts[0].byteOffset).getUint32(4, true), r: string[] = [];
  for (let i = 0; i < n && (b < bouts.length - 1 || p < bouts[b].length); i++) {
    const long = u16();
    let options = octet(), s = "";
    const styles = options & 8 ? u16() : 0, extra = options & 4 ? u32() : 0;
    for (let k = 0; k < long; k++) {
      if (p >= bouts[b].length && b < bouts.length - 1) { b++; p = 0; options = bouts[b][p++]; }
      s += String.fromCharCode(options & 1 ? u16() : octet());
    }
    p += 4 * styles + extra;
    r.push(s);
  }
  return r;
}

export function lireXls(octets: Uint8Array): FeuilleXls[] {
  const o = flux(octets), v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  const u16 = (p: number) => v.getUint16(p, true), u32 = (p: number) => v.getUint32(p, true);
  if (u16(0) !== 0x809 || u16(4) !== 0x600) throw new Error("Ce classeur vient d'une version d'Excel antérieure à 1997. Enregistrez-le en .xlsx.");
  const rk = (p: number) => {
    const n = v.getInt32(p, true);
    let x: number;
    if (n & 2) x = n >> 2; else { const d = new DataView(new ArrayBuffer(8)); d.setInt32(4, n & ~3, true); x = d.getFloat64(0, true); }
    return n & 1 ? x / 100 : x;
  };
  const texte = (p: number, long: number) => { const large = o[p] & 1; let s = ""; for (let i = 0; i < long; i++) s += String.fromCharCode(large ? u16(p + 1 + 2 * i) : o[p + 1 + i]); return s; };
  const feuilles: { nom: string; debut: number }[] = [], formats = new Map<number, string>(), xf: number[] = [];
  let partagees: string[] = [], decalage = 0;
  for (let p = 0; p + 4 <= o.length;) {
    const id = u16(p), n = u16(p + 2), d = p + 4;
    if (id === 0x2f) throw new Error("Ce classeur est protégé par un mot de passe. Enregistrez-en une copie sans mot de passe.");
    if (id === 0x85 && o[d + 5] === 0) feuilles.push({ debut: u32(d), nom: texte(d + 7, o[d + 6]) });
    else if (id === 0x22) decalage = u16(d) ? 1462 : 0;
    else if (id === 0x41e) formats.set(u16(d), texte(d + 4, u16(d + 2)));
    else if (id === 0xe0) xf.push(u16(d + 2));
    else if (id === 0xfc) {
      const bouts = [o.subarray(d, d + n)];
      for (let q = d + n; u16(q) === 0x3c; q += 4 + u16(q + 2)) bouts.push(o.subarray(q + 4, q + 4 + u16(q + 2)));
      partagees = chaines(bouts);
    } else if (id === 0x0a) break;
    p = d + n;
  }
  const estDate = (x: number) => { const f = xf[x] ?? 0; return (f >= 14 && f <= 22) || /[dyj]/i.test((formats.get(f) ?? "").replace(/\[[^\]]*\]|"[^"]*"|\\./g, "")); };
  const nombre = (x: number, style: number) => estDate(style) && x > 0 && x < 2958466 ? new Date((Math.floor(x) + decalage - 25569) * 864e5).toISOString().slice(0, 10) : Number.isInteger(x) ? String(x) : x.toFixed(2).replace(".", ",");
  return feuilles.map(({ nom, debut }) => {
    const lignes: string[][] = [];
    let attente: [number, number] | null = null;
    const poser = (l: number, c: number, t: string) => { (lignes[l] ??= [])[c] = t.replace(/\s+/g, " ").trim(); };
    for (let p = debut; p + 4 <= o.length;) {
      const id = u16(p), n = u16(p + 2), d = p + 4;
      if (id === 0x0a) break;
      if (id === 0xfd) poser(u16(d), u16(d + 2), partagees[u32(d + 6)] ?? "");
      else if (id === 0x203) poser(u16(d), u16(d + 2), nombre(v.getFloat64(d + 6, true), u16(d + 4)));
      else if (id === 0x27e) poser(u16(d), u16(d + 2), nombre(rk(d + 6), u16(d + 4)));
      else if (id === 0xbd) for (let k = 0; k < (n - 6) / 6; k++) poser(u16(d), u16(d + 2) + k, nombre(rk(d + 6 + 6 * k), u16(d + 4 + 6 * k)));
      else if (id === 0x204) poser(u16(d), u16(d + 2), texte(d + 8, u16(d + 6)));
      else if (id === 0x06) {
        if (u16(d + 12) !== 0xffff) poser(u16(d), u16(d + 2), nombre(v.getFloat64(d + 6, true), u16(d + 4)));
        else if (o[d + 6] === 0) attente = [u16(d), u16(d + 2)];
      } else if (id === 0x207 && attente) { poser(...attente, texte(d + 2, u16(d))); attente = null; }
      p = d + n;
    }
    return { nom, lignes: Array.from(lignes, (l) => Array.from(l ?? [], (c) => c ?? "")).filter((l) => l.some(Boolean)) };
  }).filter((f) => f.lignes.length);
}
