/* Definición del PDF de una cotización (pdfmake).
   Este módulo es puro: no usa window ni document, así que sirve igual en el
   navegador (src/utils/pdf.js) y en un servidor Node (p. ej. el futuro MCP). */

import { SC, SL } from "../constants/ui.js";
import { calcTotals, fmtDate, fmtNum, fmtQuoteNumber, quoteLabel, safeUrl, today } from "./format.js";

const BLACK = "#000000";
const GRAY = "#535353";
const BG_TOP = "#f5f5f5";
const LINK = "#2563eb";
const RED = "#dc2626";

// Márgenes de página en puntos (32 px de la versión HTML ≈ 24 pt).
const MX = 24;
const MT = 28;
const MB = 48;

const LOGO = 39; // 52 px
const BADGE_W = 70;
const BADGE_H = 14;

/** Nombre del archivo: Cotizacion_COT-012_Nombre_Cliente.pdf */
export function quotePdfFilename(q, iss = {}) {
  const fileNumber =
    q.number != null ? quoteLabel(q.number, iss.quotePrefix).replace(/[^a-zA-Z0-9-]+/g, "") : "sin_numero";
  const clientSlug = (q.client?.name || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return `Cotizacion_${fileNumber}_${clientSlug || "cliente"}.pdf`;
}

const initialsOf = (name) =>
  (name || "")
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "N!";

/** Ancho y alto de un PNG o JPEG en data URL (sin decodificar la imagen). */
function imageSize(dataUrl) {
  try {
    const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1, dataUrl.indexOf(",") + 1 + 200_000));
    const at = (i) => bin.charCodeAt(i);
    if (bin.startsWith("\x89PNG")) {
      return { w: ((at(16) << 24) | (at(17) << 16) | (at(18) << 8) | at(19)) >>> 0, h: ((at(20) << 24) | (at(21) << 16) | (at(22) << 8) | at(23)) >>> 0 };
    }
    let i = 2; // JPEG: buscar el marcador SOF
    while (i < bin.length - 9) {
      if (at(i) !== 0xff) { i++; continue; }
      const marker = at(i + 1);
      const len = (at(i + 2) << 8) | at(i + 3);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { h: (at(i + 5) << 8) | at(i + 6), w: (at(i + 7) << 8) | at(i + 8) };
      }
      i += 2 + len;
    }
  } catch { /* formato no reconocido */ }
  return null;
}

const escAttr = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Logo recortado en círculo (como object-fit: cover) usando un SVG con clipPath. */
function circularLogo(dataUrl) {
  const size = imageSize(dataUrl);
  if (!size?.w || !size?.h) return { image: dataUrl, width: LOGO, height: LOGO };
  // Logos transparentes: el fondo blanco y el borde se dibujan dentro del SVG.
  const scale = Math.max(100 / size.w, 100 / size.h);
  const w = size.w * scale;
  const h = size.h * scale;
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${LOGO}" height="${LOGO}" viewBox="0 0 100 100">` +
      `<defs><clipPath id="logo"><circle cx="50" cy="50" r="50"/></clipPath></defs>` +
      `<circle cx="50" cy="50" r="50" fill="#ffffff"/>` +
      `<g clip-path="url(#logo)"><image xlink:href="${escAttr(dataUrl)}" x="${(100 - w) / 2}" y="${(100 - h) / 2}" width="${w}" height="${h}"/></g>` +
      `<circle cx="50" cy="50" r="49.2" fill="none" stroke="#dddddd" stroke-width="1.6"/>` +
      `</svg>`,
    width: LOGO,
    height: LOGO,
  };
}

function logoBlock(iss, logo) {
  if (logo) return circularLogo(logo);
  // Sin logo: círculo negro con las iniciales.
  return {
    width: LOGO,
    stack: [
      { canvas: [{ type: "ellipse", x: LOGO / 2, y: LOGO / 2, r1: LOGO / 2, r2: LOGO / 2, color: BLACK }] },
      {
        text: initialsOf(iss.name),
        color: "#ffffff",
        bold: true,
        fontSize: 12,
        alignment: "center",
        width: LOGO,
        relativePosition: { x: 0, y: -LOGO / 2 - 8 },
      },
    ],
  };
}

function badge(status) {
  const sc = SC[status] || SC.draft;
  return {
    width: BADGE_W,
    stack: [
      {
        canvas: [
          { type: "rect", x: 0, y: 0, w: BADGE_W, h: BADGE_H, r: BADGE_H / 2, color: sc.bg, lineColor: sc.bd, lineWidth: 1 },
        ],
      },
      {
        text: (SL[status] || "").toUpperCase(),
        color: sc.color,
        bold: true,
        fontSize: 7.5,
        characterSpacing: 0.4,
        alignment: "center",
        relativePosition: { x: 0, y: -BADGE_H + 2.5 },
      },
    ],
  };
}

const line = (w, color = GRAY, width = 0.5) => ({
  canvas: [{ type: "line", x1: 0, y1: 0, x2: w, y2: 0, lineWidth: width, lineColor: color }],
});

const sectionTitle = (text, extra = {}) => ({
  text: text.toUpperCase(),
  fontSize: 9,
  bold: true,
  color: GRAY,
  characterSpacing: 0.6,
  ...extra,
});

/**
 * @param {object} q    cotización (mismo formato que usa la app)
 * @param {object} iss  datos del emisor, con quotePrefix
 * @param {object} [opts]
 * @param {string} [opts.logo] imagen PNG/JPEG como data URL (se recorta en círculo)
 * @returns {object} docDefinition de pdfmake
 */
export function buildQuoteDocDefinition(q, iss = {}, opts = {}) {
  const items = q.items || [];
  const client = q.client || {};
  const { sub, shp, total } = calcTotals(items);
  const expired = q.status === "sent" && q.validUntil && q.validUntil < today();
  const hasShp = items.some((i) => parseFloat(i.shipping) > 0);
  const contentW = 595.28 - MX * 2; // A4

  /* ── Encabezado gris ─────────────────────────────────────────── */
  const issuerLines = [
    { text: iss.name || "", fontSize: 13, font: "BarlowSemi", bold: true },
    ...[iss.title, iss.website, iss.phone, iss.email].filter(Boolean).map((t) => ({ text: t, fontSize: 9 })),
  ];

  const header = {
    margin: [-MX, -MT, -MX, 0],
    table: {
      widths: ["*"],
      body: [
        [
          {
            fillColor: BG_TOP,
            border: [false, false, false, false],
            margin: [MX, 15, MX, 13],
            columns: [
              {
                width: "*",
                columns: [
                  { width: LOGO, ...logoBlock(iss, opts.logo) },
                  { width: "*", margin: [9, 0, 0, 0], stack: issuerLines, lineHeight: 1.2 },
                ],
              },
              {
                width: 150,
                alignment: "right",
                stack: [
                  {
                    text: [
                      { text: "Cotización Nro: ", font: "BarlowSemi", bold: true },
                      { text: fmtQuoteNumber(q.number, iss.quotePrefix), bold: true },
                    ],
                    fontSize: 11,
                  },
                  { text: `Emisión: ${fmtDate(q.issueDate)}`, fontSize: 8, color: GRAY, margin: [0, 4, 0, 0] },
                  {
                    text: `Válida hasta: ${fmtDate(q.validUntil)}${expired ? " (vencida)" : ""}`,
                    fontSize: 8,
                    color: expired ? RED : GRAY,
                  },
                  { columns: [{ width: "*", text: "" }, badge(q.status)], margin: [0, 6, 0, 0] },
                ],
              },
            ],
          },
        ],
      ],
    },
    layout: "noBorders",
  };

  /* ── Cliente y equipo ────────────────────────────────────────── */
  const clientLines = [
    client.name && { text: client.name, fontSize: 13, bold: true },
    client.contact && { text: client.contact, fontSize: 9, margin: [0, 2, 0, 0] },
    client.rut && { text: `RUT: ${client.rut}`, fontSize: 9 },
    client.phone && { text: `Tel: ${client.phone}`, fontSize: 9 },
    client.website && { text: client.website, fontSize: 9 },
  ].filter(Boolean);

  const eq = q.equipment?.enabled
    ? [
        ["Marca", q.equipment.brand],
        ["Modelo", q.equipment.model],
        ["N° Serie", q.equipment.serial],
        ["Año", q.equipment.year],
        ["Obs.", q.equipment.extra],
      ].filter(([, v]) => v)
    : [];

  const clientBlock = {
    margin: [0, 18, 0, 16],
    columns: [
      { width: "50%", stack: clientLines.length ? clientLines : [{ text: "" }] },
      eq.length
        ? {
            width: "50%",
            margin: [13, 0, 0, 0],
            stack: [
              sectionTitle("Detalle del equipo", { fontSize: 8, margin: [0, 0, 0, 4] }),
              {
                table: {
                  body: eq.map(([l, v]) => [
                    { text: `${l}:`, fontSize: 9, bold: true, color: GRAY, noWrap: true, margin: [0, 0, 6, 1] },
                    { text: String(v), fontSize: 9, margin: [0, 0, 0, 1] },
                  ]),
                },
                layout: {
                  defaultBorder: false,
                  paddingLeft: () => 0,
                  paddingRight: () => 0,
                  paddingTop: () => 0,
                  paddingBottom: () => 1,
                },
              },
            ],
          }
        : { width: "50%", text: "" },
    ],
  };
  // Línea vertical a la izquierda del detalle de equipo.
  if (eq.length) {
    clientBlock.columns[1] = {
      width: "50%",
      table: { widths: ["*"], body: [[{ ...clientBlock.columns[1], margin: [13, 0, 0, 0] }]] },
      layout: {
        hLineWidth: () => 0,
        vLineWidth: (i) => (i === 0 ? 0.75 : 0),
        vLineColor: () => "#e0e0e0",
        paddingLeft: () => 0,
        paddingRight: () => 0,
        paddingTop: () => 0,
        paddingBottom: () => 0,
      },
    };
  }

  /* ── Ítems ───────────────────────────────────────────────────── */
  const th = (text, alignment = "center") => ({ text, alignment, fontSize: 10, font: "BarlowSemi", bold: true });
  const headRow = [th("Artículo", "left"), th("Cantidad"), th("Precio unit."), ...(hasShp ? [th("Envío")] : []), th("SUBTOTAL", "right")];

  const rows = items
    .filter((i) => String(i.description || "").trim())
    .map((item) => {
      const qty = parseFloat(item.qty) || 0;
      const lineTotal = (parseFloat(item.unitPrice) || 0) * qty;
      const link = safeUrl(item.link);
      return [
        {
          stack: [
            { text: item.description, bold: true, fontSize: 9 },
            ...(link ? [{ text: item.link, link, color: LINK, fontSize: 8, decoration: "underline" }] : []),
          ],
        },
        { text: `${item.qty ?? ""} ${qty === 1 ? "Unidad" : "Unidades"}`, alignment: "center", fontSize: 9 },
        { text: fmtNum(item.unitPrice, q.currency), alignment: "center", fontSize: 9 },
        ...(hasShp
          ? [{ text: item.shipping ? fmtNum(item.shipping, q.currency) : "—", alignment: "center", fontSize: 9 }]
          : []),
        { text: fmtNum(lineTotal, q.currency), alignment: "right", fontSize: 9 },
      ];
    });

  const itemsTable = {
    table: {
      headerRows: 1,
      widths: hasShp ? ["40%", "*", "*", "*", "*"] : ["40%", "*", "*", "*"],
      body: [headRow, ...rows],
    },
    layout: {
      hLineWidth: (i) => (i === 0 ? 0 : 0.5),
      vLineWidth: () => 0,
      hLineColor: () => GRAY,
      paddingLeft: (i) => (i === 0 ? 0 : 4),
      paddingRight: (i, node) => (i === node.table.widths.length - 1 ? 0 : 4),
      paddingTop: (i) => (i === 0 ? 0 : 6),
      paddingBottom: (i) => (i === 0 ? 5 : 6),
    },
    margin: [0, 0, 0, 12],
  };

  /* ── Totales ─────────────────────────────────────────────────── */
  const totRow = (l, v, big = false) => [
    { text: l, fontSize: big ? 12 : 9, bold: big, color: GRAY, margin: [0, big ? 3 : 0, 18, 1] },
    { text: v, fontSize: big ? 12 : 9, bold: big, color: GRAY, alignment: "right", margin: [0, big ? 3 : 0, 0, 1] },
  ];
  const totals = {
    columns: [
      { width: "*", text: "" },
      {
        width: "auto",
        table: {
          body: [
            ...(shp > 0 ? [totRow("Subtotal", fmtNum(sub, q.currency)), totRow("Envío", fmtNum(shp, q.currency))] : []),
            totRow("Total:", fmtNum(total, q.currency), true),
          ],
        },
        layout: "noBorders",
      },
    ],
    margin: [0, 0, 0, 18],
  };

  /* ── Notas y pago ────────────────────────────────────────────── */
  const notes = q.notes
    ? {
        unbreakable: false,
        stack: [
          sectionTitle("Notas y condiciones", { margin: [0, 0, 0, 4] }),
          line(contentW),
          { text: q.notes, fontSize: 9, color: GRAY, lineHeight: 1.4, margin: [0, 6, 0, 0] },
        ],
        margin: [0, 0, 0, 16],
      }
    : null;

  const payField = (label, value) =>
    value ? { text: [{ text: `${label}: `, font: "BarlowSemi" }, String(value)], fontSize: 8.5, color: GRAY, lineHeight: 1.35 } : null;
  const payment =
    iss.bank || iss.accountNumber
      ? {
          unbreakable: true,
          stack: [
            sectionTitle("Información de pago", { font: "BarlowSemi", margin: [0, 0, 0, 5] }),
            ...[
              payField("Banco", iss.bank),
              payField("Nombre", iss.accountName),
              payField("Número de cuenta", iss.accountNumber),
              payField("Tipo de cuenta", iss.accountType),
            ].filter(Boolean),
          ],
          margin: [0, 0, 0, 12],
        }
      : null;

  /* ── Pie de página (en todas las páginas) ────────────────────── */
  const contact = [iss.email && `Correo electrónico: ${iss.email}`, iss.phone && `Teléfono: ${iss.phone}`]
    .filter(Boolean)
    .join("   |   ");
  const footer = (currentPage, pageCount) => ({
    margin: [MX, 8, MX, 0],
    stack: [
      line(contentW, "#cccccc"),
      {
        text: `${iss.name || ""}${iss.title ? ` · ${iss.title}` : ""}`,
        fontSize: 7.5,
        font: "BarlowSemi",
        color: GRAY,
        alignment: "center",
        margin: [0, 6, 0, 0],
      },
      ...(contact ? [{ text: contact, fontSize: 7.5, color: GRAY, alignment: "center" }] : []),
      ...(pageCount > 1
        ? [{ text: `Página ${currentPage} de ${pageCount}`, fontSize: 7, color: "#999999", alignment: "center" }]
        : []),
    ],
  });

  return {
    pageSize: "A4",
    pageMargins: [MX, MT, MX, MB],
    info: {
      title: quotePdfFilename(q, iss).replace(/\.pdf$/, ""),
      author: iss.name || "",
      subject: "Cotización",
    },
    defaultStyle: { font: "Barlow", fontSize: 9, color: BLACK },
    content: [header, clientBlock, itemsTable, totals, notes, payment].filter(Boolean),
    footer,
  };
}

/** Fuentes que espera la definición (los nombres de archivo los resuelve cada entorno). */
export const PDF_FONT_FILES = {
  // Sin cursivas: la plantilla no las usa y así se cargan menos archivos.
  Barlow: {
    normal: "Barlow_400Regular.ttf",
    bold: "Barlow_700Bold.ttf",
    italics: "Barlow_400Regular.ttf",
    bolditalics: "Barlow_700Bold.ttf",
  },
  BarlowSemi: {
    normal: "Barlow_500Medium.ttf",
    bold: "Barlow_600SemiBold.ttf",
    italics: "Barlow_500Medium.ttf",
    bolditalics: "Barlow_600SemiBold.ttf",
  },
};
