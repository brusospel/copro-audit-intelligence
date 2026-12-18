import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Moteurs de lecture des PDF scannés, livrés avec l'application sous leur nom d'origine : rien n'est téléchargé à l'usage. */
const MOTEURS: Record<string, string> = {
  "moteurs/tesseract.js": "tesseract.js/dist/worker.min.js",
  "moteurs/tesseract-core.js": "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "moteurs/fra.traineddata.gz": "@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz",
  // Décodeurs des images compressées par les scanners : JBIG2, télécopie, JPEG 2000, profils de couleur.
  "moteurs/jbig2.wasm": "pdfjs-dist/wasm/jbig2.wasm",
  "moteurs/openjpeg.wasm": "pdfjs-dist/wasm/openjpeg.wasm",
  "moteurs/qcms_bg.wasm": "pdfjs-dist/wasm/qcms_bg.wasm",
};
const lire = (f: string) => readFileSync(new URL(`node_modules/${MOTEURS[f]}`, import.meta.url));
const moteurs = (): Plugin => ({
  name: "moteurs",
  configureServer(s) {
    s.middlewares.use((req, res, suite) => {
      const f = (req.url ?? "").slice(1).split("?")[0];
      if (!(f in MOTEURS)) return suite();
      res.setHeader("Content-Type", f.endsWith(".js") ? "text/javascript" : f.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
      res.end(lire(f));
    });
  },
  generateBundle() { for (const f in MOTEURS) this.emitFile({ type: "asset", fileName: f, source: lire(f) }); },
});

// Port fixe attendu par src-tauri/tauri.conf.json (devUrl).
export default defineConfig({
  plugins: [react(), moteurs()],
  clearScreen: false,
  server: { port: 1440, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
});
