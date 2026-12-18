// Petits PDF faits à la main : une photo à lire par reconnaissance de texte, ou les fausses factures de la démonstration.
const octets = (s: string) => Uint8Array.from(s, (c) => { const n = c.charCodeAt(0); return n < 256 ? n : c === "€" ? 128 : 63; });

function assembler(objets: Uint8Array[]): Uint8Array {
  const bouts: Uint8Array[] = [octets("%PDF-1.4\n")], positions: number[] = [];
  let n = bouts[0].length;
  const ajouter = (b: Uint8Array) => { bouts.push(b); n += b.length; };
  objets.forEach((o, i) => { positions.push(n); ajouter(octets(`${i + 1} 0 obj\n`)); ajouter(o); ajouter(octets("\nendobj\n")); });
  const table = n;
  ajouter(octets(`xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${objets.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`));
  const r = new Uint8Array(n);
  bouts.reduce((p, b) => { r.set(b, p); return p + b.length; }, 0);
  return r;
}
const flux = (entete: string, b: Uint8Array) => { const a = octets(`<<${entete}/Length ${b.length}>>\nstream\n`), z = octets("\nendstream"), r = new Uint8Array(a.length + b.length + z.length); r.set(a); r.set(b, a.length); r.set(z, a.length + b.length); return r; };

/** Une page A4 qui contient l'image JPEG, sans la déformer. */
export function pdfImage(jpeg: Uint8Array, l: number, h: number): Uint8Array {
  const [pl, ph] = l > h ? [842, 595] : [595, 842], e = Math.min(pl / l, ph / h);
  return assembler([
    octets("<</Type/Catalog/Pages 2 0 R>>"), octets("<</Type/Pages/Kids[3 0 R]/Count 1>>"),
    octets(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pl} ${ph}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`),
    flux(`/Type/XObject/Subtype/Image/Width ${l}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, jpeg),
    flux("", octets(`q ${(l * e).toFixed(2)} 0 0 ${(h * e).toFixed(2)} ${((pl - l * e) / 2).toFixed(2)} ${((ph - h * e) / 2).toFixed(2)} cm /I Do Q`)),
  ]);
}

/** Texte posé sur une page A4. y se compte depuis le haut. */
export interface Trace { x: number; y: number; texte: string; taille?: number; gras?: boolean }
export function pdfTexte(traces: Trace[], filets: number[] = []): Uint8Array {
  const echapper = (s: string) => s.replace(/[\\()]/g, "\\$&");
  const contenu = filets.map((y) => `0.8 G 50 ${842 - y} m 545 ${842 - y} l S`).join("\n") + "\n" + traces.map((t) => `BT /${t.gras ? "B" : "F"} ${t.taille ?? 10} Tf ${t.x} ${842 - t.y} Td (${echapper(t.texte)}) Tj ET`).join("\n");
  const police = (n: string) => octets(`<</Type/Font/Subtype/Type1/BaseFont/${n}/Encoding/WinAnsiEncoding>>`);
  return assembler([
    octets("<</Type/Catalog/Pages 2 0 R>>"), octets("<</Type/Pages/Kids[3 0 R]/Count 1>>"),
    octets("<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F 4 0 R/B 5 0 R>>>>/Contents 6 0 R>>"),
    police("Helvetica"), police("Helvetica-Bold"), flux("", octets(contenu)),
  ]);
}
