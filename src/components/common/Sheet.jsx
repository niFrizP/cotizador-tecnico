import { useEffect, useId } from "react";

/* Hoja que sube desde abajo en el teléfono (en escritorio aparece centrada).
   Se cierra con Escape, tocando fuera o con onClose. */
export default function Sheet({ open, onClose, title, children }) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined}>
        {title && <div id={titleId} className="sheet-title">{title}</div>}
        {children}
      </div>
    </>
  );
}

export function SheetItem({ icon: Icon, children, onClick, danger, current }) {
  return (
    <button type="button" className={"sheet-item" + (danger ? " sheet-item--danger" : "")} onClick={onClick} aria-current={current ? "true" : undefined}>
      {Icon && <Icon size={20} strokeWidth={2} aria-hidden="true" />}
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
    </button>
  );
}
