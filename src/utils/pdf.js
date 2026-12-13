/* Genera el PDF de la cotización en el navegador y lo descarga (o lo comparte
   en el teléfono). Antes se abría una ventana con window.print(), que en
   móviles fallaba: bloqueo de ventanas emergentes y panel de impresión. */

import { safeImageSrc } from "./format";
import { buildQuoteDocDefinition, PDF_FONT_FILES, quotePdfFilename } from "./pdfDoc";

import regularUrl from "../assets/fonts/Barlow_400Regular.ttf?url";
import mediumUrl from "../assets/fonts/Barlow_500Medium.ttf?url";
import semiBoldUrl from "../assets/fonts/Barlow_600SemiBold.ttf?url";
import boldUrl from "../assets/fonts/Barlow_700Bold.ttf?url";

const FONT_URLS = {
  "Barlow_400Regular.ttf": regularUrl,
  "Barlow_500Medium.ttf": mediumUrl,
  "Barlow_600SemiBold.ttf": semiBoldUrl,
  "Barlow_700Bold.ttf": boldUrl,
};

let pdfMakePromise = null;

/** Carga pdfmake y las fuentes solo la primera vez que se pide un PDF. */
function loadPdfMake() {
  if (!pdfMakePromise) {
    pdfMakePromise = (async () => {
      const mod = await import("pdfmake/build/pdfmake");
      const pdfMake = mod.default ?? mod;
      const origin = window.location.origin;
      const abs = (u) => new URL(u, window.location.href).href;
      const fonts = Object.fromEntries(
        Object.entries(PDF_FONT_FILES).map(([family, styles]) => [
          family,
          Object.fromEntries(Object.entries(styles).map(([style, file]) => [style, abs(FONT_URLS[file])])),
        ]),
      );
      pdfMake.addFonts(fonts);
      // Solo se permite descargar recursos (las fuentes) desde este mismo sitio.
      pdfMake.setUrlAccessPolicy((url) => {
        try { return new URL(url).origin === origin; } catch { return false; }
      });
      return pdfMake;
    })().catch((err) => {
      pdfMakePromise = null;
      throw err;
    });
  }
  return pdfMakePromise;
}

/** Convierte el logo (PNG, JPG, SVG, WebP…) en un PNG circular, como en la vista previa. */
async function circularLogo(src, size = 160) {
  const safe = safeImageSrc(src);
  if (!safe) return null;
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      if (!safe.startsWith("data:")) el.crossOrigin = "anonymous";
      el.src = safe;
    });
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.closePath();
    // Fondo blanco: un PNG transparente con el dibujo en negro desaparecía sobre negro.
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.clip();
    // object-fit: cover
    const w = img.naturalWidth || img.width || size;
    const h = img.naturalHeight || img.height || size;
    const scale = Math.max(size / w, size / h);
    const dw = w * scale;
    const dh = h * scale;
    ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
    return canvas.toDataURL("image/png");
  } catch {
    return null; // Si el logo no se puede leer, se usan las iniciales.
  }
}

/** @returns {Promise<{ blob: Blob, filename: string }>} */
export async function createQuotePdf(q, iss) {
  const [pdfMake, logo] = await Promise.all([loadPdfMake(), circularLogo(iss.logoDataUrl)]);
  const doc = buildQuoteDocDefinition(q, iss, { logo });
  const blob = await pdfMake.createPdf(doc).getBlob();
  return { blob, filename: quotePdfFilename(q, iss) };
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari necesita que la URL siga viva un rato después del clic.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const isTouchDevice = () =>
  typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/**
 * Genera el PDF y lo entrega.
 * - share: true → en teléfonos abre el menú de compartir (WhatsApp, correo, Archivos…);
 *   si no se puede, descarga.
 * @returns {Promise<"downloaded" | "shared" | "cancelled">}
 */
export async function generatePDF(q, iss, { share = false } = {}) {
  const { blob, filename } = await createQuotePdf(q, iss);

  if (share && isTouchDevice() && typeof navigator.share === "function") {
    const file = new File([blob], filename, { type: "application/pdf" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename.replace(/\.pdf$/, "") });
        return "shared";
      } catch (err) {
        if (err?.name === "AbortError") return "cancelled";
        // NotAllowedError (se perdió el gesto del usuario) u otro: se descarga.
      }
    }
  }

  downloadBlob(blob, filename);
  return "downloaded";
}
