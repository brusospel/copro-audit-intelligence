// Degré de certitude d'une anomalie. Une estimation propre à l'application : elle dit si le fait est établi ou s'il reste à vérifier, jamais s'il y a faute.
import type { Constat } from "./controles.ts";
import { estDouble } from "./pointage.ts";

/** Écart arithmétique ou absence constatée : proche de 100. Indice tiré d'un libellé ou d'une moyenne : 60 et moins. */
const BASE: Record<string, number> = {
  C01: 99, C02: 99, C03: 98, C04: 60, C05: 95, C06: 95, C07: 70, C08: 55, C09: 95, C10: 90, C11: 75, C12: 92, C13: 75, C14: 70, C15: 80, C16: 70, C17: 88, C18: 65, C19: 60, C20: 92, C21: 50,
  B01: 90, B02: 85, B03: 88, B04: 80, B05: 96, B06: 95, B07: 92, B08: 80, B09: 88, B10: 82, B11: 95, B12: 80, B13: 60,
  P01: 95, P02: 90, P03: 85, P04: 72, P05: 50, P06: 55, P07: 65, P08: 40, P09: 80, P10: 70, P11: 70,
  S01: 92, S02: 60, S03: 85, S04: 65, S05: 70, S06: 50, S07: 60, S08: 70, F01: 92, F02: 85, F03: 85, F04: 90, T01: 97, T02: 92, T03: 50, T04: 95, T05: 92,
  V01: 70, V02: 75, V03: 75, V04: 90, V05: 55, V06: 80, V07: 88, V08: 80,
};
export const confiance = (k: Constat) => k.confiance ?? (k.code.startsWith("G-") ? 90 : BASE[k.code] ?? 60);
export type Certitude = "etabli" | "probable" | "verifier";
export const certitude = (k: Constat): Certitude => { const c = confiance(k); return c >= 90 ? "etabli" : c >= 60 ? "probable" : "verifier"; };
export const direCertitude = (k: Constat) => ({ etabli: estDouble(k) ? "Doublon confirmé" : "Fait établi", probable: estDouble(k) ? "Doublon probable" : "Anomalie probable", verifier: "Simple point à vérifier" })[certitude(k)];
