/* PDF en el servidor con la MISMA plantilla que usa la app (src/utils/pdfDoc.js). */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pdfmake from "pdfmake";
import { buildQuoteDocDefinition, PDF_FONT_FILES, quotePdfFilename } from "../../src/utils/pdfDoc.js";

// En Vercel las fuentes se incluyen con "includeFiles" (vercel.json). Según cómo
// se empaquete la función, quedan junto al directorio de trabajo o junto a este
// archivo: se usa la primera carpeta que exista.
const FONT_DIR_CANDIDATES = [
  path.join(process.cwd(), "src", "assets", "fonts"),
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "assets", "fonts"),
  "/var/task/src/assets/fonts",
];
const FONT_DIR =
  FONT_DIR_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "Barlow_400Regular.ttf"))) ?? FONT_DIR_CANDIDATES[0];

let ready = false;
function setup() {
  if (ready) return;
  if (!fs.existsSync(path.join(FONT_DIR, "Barlow_400Regular.ttf"))) {
    throw new Error(`No se encontraron las fuentes del PDF (buscadas en: ${FONT_DIR_CANDIDATES.join(", ")})`);
  }
  pdfmake.addFonts(
    Object.fromEntries(
      Object.entries(PDF_FONT_FILES).map(([family, styles]) => [
        family,
        Object.fromEntries(Object.entries(styles).map(([style, file]) => [style, path.join(FONT_DIR, file)])),
      ]),
    ),
  );
  // El servidor no descarga nada de internet ni lee archivos fuera de las fuentes.
  pdfmake.setUrlAccessPolicy(() => false);
  pdfmake.setLocalAccessPolicy((p) => path.resolve(p).startsWith(FONT_DIR));
  ready = true;
}

// pdfmake solo lee PNG y JPEG; con otro formato (SVG, WebP) van las iniciales.
// El recorte en círculo lo hace la plantilla.
const pdfReadyLogo = (src) =>
  typeof src === "string" && /^data:image\/(png|jpe?g);base64,/i.test(src) ? src : undefined;

/** @returns {Promise<{ buffer: Buffer, filename: string }>} */
export async function renderQuotePdf(quote, issuer) {
  setup();
  const doc = buildQuoteDocDefinition(quote, issuer, { logo: pdfReadyLogo(issuer.logoDataUrl) });
  const buffer = await pdfmake.createPdf(doc).getBuffer();
  return { buffer, filename: quotePdfFilename(quote, issuer) };
}
