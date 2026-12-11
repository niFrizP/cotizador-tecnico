import { useState } from "react";
import { Copy, Eye, FileText, MoreVertical, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Btn, IB } from "../common/Atoms";
import Sheet, { SheetItem } from "../common/Sheet";
import { C, SC, SL } from "../../constants/ui";
import { fmtDate, fmtNum, pad, quoteLabel, today } from "../../utils/format";

function StatusBadge({ status, small }) {
  const sc = SC[status];
  return (
    <span style={{ padding: small ? "2px 8px" : "3px 11px", borderRadius: 20, fontSize: small ? 9.5 : 10, fontWeight: 700, letterSpacing: ".4px", background: sc.bg, color: sc.color, border: `1px solid ${sc.bd}`, whiteSpace: "nowrap" }}>
      {SL[status].toUpperCase()}
    </span>
  );
}

export default function ListView({ quotePrefix = "", quotes, onNew, onEdit, onPreview, onDelete, onDup, totals, responsive }) {
  const [flt, setFlt] = useState("all");
  const [srch, setSrch] = useState("");
  const [menuFor, setMenuFor] = useState(null);
  const { isCompact } = responsive;
  const shownNumber = (q) => (quotePrefix ? quoteLabel(q.number, quotePrefix) : `#${quoteLabel(q.number)}`);
  const term = srch.trim().toLowerCase().replace(/^#/, "");
  const rows = quotes.filter(q => {
    if (flt !== "all" && q.status !== flt) return false;
    if (!term) return true;
    const numberText = q.number != null ? `${q.number} ${pad(q.number)} ${quoteLabel(q.number, quotePrefix).toLowerCase()}` : "";
    return (q.client?.name ?? "").toLowerCase().includes(term)
      || (q.client?.contact ?? "").toLowerCase().includes(term)
      || numberText.includes(term);
  });
  const askDelete = (q) => {
    const label = q.number != null ? shownNumber(q) : "esta cotización";
    if (confirm(`¿Eliminar la cotización ${label}${q.client?.name ? ` de ${q.client.name}` : ""}? No se puede deshacer.`)) onDelete(q.id);
  };
  const runFromMenu = (fn) => {
    const q = menuFor;
    setMenuFor(null);
    fn(q);
  };

  return (
    <div style={{ maxWidth: 940 }} className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Cotizaciones</h1>
          <p className="page-sub">{quotes.length} documento{quotes.length !== 1 ? "s" : ""}</p>
        </div>
        {!isCompact && (
          <Btn s onClick={onNew}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Plus size={16} aria-hidden="true" /> Nueva cotización</span>
          </Btn>
        )}
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 16, flexDirection: isCompact ? "column" : "row-reverse", alignItems: isCompact ? "stretch" : "center" }}>
        <div className="search" style={{ width: isCompact ? "100%" : 240, flexShrink: 0 }}>
          <Search size={16} aria-hidden="true" />
          <input value={srch} onChange={e => setSrch(e.target.value)} type="search" aria-label="Buscar por cliente o número" placeholder="Buscar cliente o N°…" style={{ width: "100%", padding: "8px 13px", borderRadius: 20, border: "1.5px solid #ccc", fontSize: 13, background: "#fff" }} />
        </div>
        <div className="chips" style={{ flex: 1 }} role="group" aria-label="Filtrar por estado">
          {["all", "draft", "sent", "accepted", "rejected"].map(s => (
            <button key={s} type="button" className="ui-chip" aria-pressed={flt === s} onClick={() => setFlt(s)} style={{ flexShrink: 0, padding: "5px 14px", borderRadius: 20, fontSize: 11, fontWeight: 700, letterSpacing: ".5px", border: `1.5px solid ${flt === s ? "#000" : "#ccc"}`, background: flt === s ? "#000" : "#fff", color: flt === s ? "#fff" : "#666", transition: "all .12s" }}>
              {s === "all" ? "TODAS" : SL[s].toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "56px 20px", color: C.gray }}>
          <FileText size={44} strokeWidth={1.5} aria-hidden="true" style={{ marginBottom: 12, color: "#bbb" }} />
          <p style={{ fontSize: 15, fontWeight: 500 }}>{quotes.length === 0 ? "No hay cotizaciones aún." : "Ninguna cotización coincide con el filtro."}</p>
          {quotes.length === 0 && <Btn s onClick={onNew} style={{ marginTop: 18 }}>Crear la primera</Btn>}
        </div>
      ) : isCompact ? (
        <div className="card">
          {rows.map(q => {
            const total = q.summary?.total ?? totals(q.items).total;
            const exp = q.status === "sent" && q.validUntil < today();
            return (
              <div key={q.id} className="list-row">
                <button type="button" className="list-row-main" onClick={() => onPreview(q)} aria-label={`Ver cotización ${shownNumber(q)}${q.client?.name ? ` de ${q.client.name}` : ""}`}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 11, color: C.gray, fontWeight: 700, letterSpacing: ".6px" }}>{shownNumber(q)}</span>
                    <span style={{ display: "block", fontSize: 15, fontWeight: 700, color: C.black, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {q.client?.name || <span style={{ color: "#bbb", fontStyle: "italic", fontWeight: 400 }}>Sin cliente</span>}
                    </span>
                    <span style={{ display: "block", fontSize: 12, color: exp ? "#dc2626" : C.gray, marginTop: 2 }}>
                      Válida hasta {fmtDate(q.validUntil)}{exp ? " ⚠" : ""}
                    </span>
                  </span>
                  <span style={{ textAlign: "right", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: C.black }}>{fmtNum(total, q.currency)}</span>
                    <StatusBadge status={q.status} small />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setMenuFor(q)}
                  aria-label={`Acciones de ${shownNumber(q)}`}
                  aria-haspopup="dialog"
                  style={{ width: 40, height: 44, flexShrink: 0, border: "none", background: "transparent", color: C.gray, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 8 }}
                >
                  <MoreVertical size={20} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ background: C.bgTop, borderBottom: "2px solid #ccc" }}>
                {["N°", "Cliente", "Emisión", "Válida hasta", "Total", "Estado", ""].map(h => (
                  <th key={h} style={{ padding: "11px 16px", textAlign: "left", fontSize: 10, color: C.gray, fontWeight: 700, letterSpacing: ".8px", textTransform: "uppercase" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((q, i) => {
                const total = q.summary?.total ?? totals(q.items).total;
                const exp = q.status === "sent" && q.validUntil < today();
                return (
                  <tr key={q.id} className="ui-row" style={{ borderBottom: i < rows.length - 1 ? "1px solid #f0f0f0" : "none" }}>
                    <td style={{ padding: "13px 16px", fontSize: 13, fontWeight: 700, color: C.black }}>{shownNumber(q)}</td>
                    <td style={{ padding: "13px 16px" }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: C.black }}>{q.client?.name || <span style={{ color: "#bbb", fontStyle: "italic", fontWeight: 400 }}>Sin cliente</span>}</div>
                      {q.client?.contact && <div style={{ fontSize: 12, color: C.gray, marginTop: 1 }}>{q.client.contact}</div>}
                    </td>
                    <td style={{ padding: "13px 16px", fontSize: 13, color: C.gray }}>{fmtDate(q.issueDate)}</td>
                    <td style={{ padding: "13px 16px", fontSize: 13, color: exp ? "#dc2626" : C.gray, fontWeight: exp ? 600 : 400 }}>{fmtDate(q.validUntil)}{exp ? " ⚠" : ""}</td>
                    <td style={{ padding: "13px 16px", fontSize: 14, fontWeight: 700, color: C.black }}>{fmtNum(total, q.currency)}</td>
                    <td style={{ padding: "13px 16px" }}><StatusBadge status={q.status} /></td>
                    <td style={{ padding: "13px 16px" }}>
                      <div style={{ display: "flex", gap: 5 }}>
                        <IB title="Editar" onClick={() => onEdit(q)}><Pencil size={15} /></IB>
                        <IB title="Previsualizar" onClick={() => onPreview(q)}><Eye size={15} /></IB>
                        <IB title="Duplicar" onClick={() => onDup(q)}><Copy size={15} /></IB>
                        <IB title="Eliminar" d onClick={() => askDelete(q)}><Trash2 size={15} /></IB>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Sheet
        open={!!menuFor}
        onClose={() => setMenuFor(null)}
        title={menuFor ? `${shownNumber(menuFor)}${menuFor.client?.name ? ` · ${menuFor.client.name}` : ""}` : ""}
      >
        <SheetItem icon={Pencil} onClick={() => runFromMenu(onEdit)}>Editar</SheetItem>
        <SheetItem icon={Eye} onClick={() => runFromMenu(onPreview)}>Previsualizar</SheetItem>
        <SheetItem icon={Copy} onClick={() => runFromMenu(onDup)}>Duplicar</SheetItem>
        <div className="sheet-divider" />
        <SheetItem icon={Trash2} danger onClick={() => runFromMenu(askDelete)}>Eliminar</SheetItem>
      </Sheet>
    </div>
  );
}
