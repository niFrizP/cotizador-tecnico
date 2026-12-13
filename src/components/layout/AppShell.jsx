/* Estructura de la app, como en CtrlSales:
   - Escritorio: barra lateral negra (se puede colapsar) con el negocio, el
     botón "Nueva cotización", la navegación y el menú de la cuenta abajo.
   - Teléfono: cabecera negra arriba y barra inferior con 4 accesos + "Más".
   Sin dependencias del router: la app sigue usando "view" para navegar. */

import { useEffect, useState } from "react";
import {
  Building2,
  Check,
  ChevronDown,
  FileText,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import Sheet, { SheetItem } from "../common/Sheet";
import { safeImageSrc } from "../../utils/format";

const SIDEBAR_KEY = "cotizador-tecnico.sidebar-collapsed";

// La sección activa en la navegación (editor y vista previa son parte de Cotizaciones).
const sectionOf = (view) => (view === "editor" || view === "preview" ? "list" : view);

const initialsOf = (name) =>
  (name || "")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "N!";

function BrandLogo({ issuer, name }) {
  const logo = safeImageSrc(issuer?.logoDataUrl);
  const initials = initialsOf(name);
  return <span className="brand-logo" aria-hidden="true">{logo ? <img src={logo} alt="" /> : initials}</span>;
}

export default function AppShell({
  view,
  onNavigate,
  onNew,
  onRefresh,
  onLogout,
  onSwitchOrg,
  org,
  orgs,
  issuer,
  profile,
  isAdmin,
  isCompact,
  hideBottomNav = false,
  children,
}) {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_KEY) === "1"; } catch { return false; }
  });
  const [accountOpen, setAccountOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [orgSheetOpen, setOrgSheetOpen] = useState(false);

  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0"); } catch { /* sin almacenamiento */ }
  }, [collapsed]);

  const active = sectionOf(view);
  const businessName = org?.name || issuer?.name || "Mi negocio";
  const userName = profile.fullName || profile.email;

  const navItems = [
    { id: "list", label: "Cotizaciones", icon: FileText },
    { id: "clients", label: "Clientes", icon: Users },
    { id: "settings", label: "Ajustes", icon: Settings },
    ...(isAdmin ? [{ id: "admin", label: "Usuarios", icon: ShieldCheck }] : []),
  ];

  const go = (id) => {
    setMoreOpen(false);
    setAccountOpen(false);
    onNavigate(id);
  };

  /* ── Teléfono ─────────────────────────────────────────────────────── */
  if (isCompact) {
    const moreActive = active === "admin";
    return (
      <div className={"app app--mobile" + (hideBottomNav ? " app--no-nav" : "")}>
        <header className="topbar safe-top">
          <div className="topbar-title">
            <BrandLogo issuer={issuer} name={businessName} />
            <div style={{ minWidth: 0 }}>
              {orgs.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setOrgSheetOpen(true)}
                  aria-label="Cambiar de negocio"
                  style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", color: "#fff", padding: 0, maxWidth: "100%" }}
                >
                  <span className="topbar-name">{businessName}</span>
                  <ChevronDown size={16} aria-hidden="true" style={{ flexShrink: 0, opacity: 0.7 }} />
                </button>
              ) : (
                <div className="topbar-name">{businessName}</div>
              )}
              <div className="topbar-sub">{userName}</div>
            </div>
          </div>
          {/* Solo muestra quién tiene la sesión abierta; las opciones están en el menú ☰. */}
          <span className="topbar-avatar" title={userName} aria-label={`Sesión de ${userName}`} role="img">{initialsOf(userName)}</span>
        </header>

        <main className="app-main">{children}</main>

        {!hideBottomNav && (
          <nav className="bottom-nav" aria-label="Navegación principal">
            <button type="button" className="bottom-item" aria-current={active === "list" ? "page" : undefined} onClick={() => go("list")} aria-label="Cotizaciones" title="Cotizaciones">
              <FileText size={24} strokeWidth={active === "list" ? 2.4 : 2} aria-hidden="true" />
            </button>
            <button type="button" className="bottom-item" aria-current={active === "clients" ? "page" : undefined} onClick={() => go("clients")} aria-label="Clientes" title="Clientes">
              <Users size={24} strokeWidth={active === "clients" ? 2.4 : 2} aria-hidden="true" />
            </button>
            <button type="button" className="bottom-item bottom-item--primary" onClick={onNew} aria-label="Nueva cotización" title="Nueva cotización">
              <span className="bottom-item-plus"><Plus size={22} strokeWidth={2.6} aria-hidden="true" /></span>
            </button>
            <button type="button" className="bottom-item" aria-current={active === "settings" ? "page" : undefined} onClick={() => go("settings")} aria-label="Ajustes" title="Ajustes">
              <Settings size={24} strokeWidth={active === "settings" ? 2.4 : 2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="bottom-item"
              aria-current={moreActive ? "page" : undefined}
              aria-expanded={moreOpen ? "true" : "false"}
              aria-haspopup="dialog"
              aria-label="Menú"
              title="Menú"
              onClick={() => setMoreOpen((v) => !v)}
            >
              <Menu size={24} strokeWidth={moreOpen || moreActive ? 2.4 : 2} aria-hidden="true" />
            </button>
          </nav>
        )}

        <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Menú">
          <div className="sheet-account">
            <span className="topbar-avatar" aria-hidden="true">{initialsOf(userName)}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: "#000", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{userName}</div>
              <div style={{ fontSize: 12, color: "#535353", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {[profile.fullName ? profile.email : null, businessName, isAdmin ? "Admin" : null].filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>
          <div className="sheet-divider" />
          {isAdmin && <SheetItem icon={ShieldCheck} current={active === "admin"} onClick={() => go("admin")}>Usuarios</SheetItem>}
          {orgs.length > 1 && (
            <SheetItem icon={Building2} onClick={() => { setMoreOpen(false); setOrgSheetOpen(true); }}>Cambiar de negocio</SheetItem>
          )}
          <SheetItem icon={RefreshCw} onClick={() => { setMoreOpen(false); onRefresh(); }}>Recargar</SheetItem>
          <div className="sheet-divider" />
          <SheetItem icon={LogOut} danger onClick={() => { setMoreOpen(false); onLogout(); }}>Cerrar sesión</SheetItem>
        </Sheet>

        <Sheet open={orgSheetOpen} onClose={() => setOrgSheetOpen(false)} title="Negocio activo">
          {orgs.map((o) => (
            <SheetItem
              key={o.id}
              icon={o.id === org?.id ? Check : Building2}
              current={o.id === org?.id}
              onClick={() => { setOrgSheetOpen(false); onSwitchOrg(o.id); }}
            >
              {o.name}
            </SheetItem>
          ))}
        </Sheet>
      </div>
    );
  }

  /* ── Escritorio ───────────────────────────────────────────────────── */
  return (
    <div className="app">
      <aside className={"sidebar" + (collapsed ? " sidebar--collapsed" : "")} aria-label="Menú">
        <div className="sidebar-brand">
          <BrandLogo issuer={issuer} name={businessName} />
          {!collapsed && (
            <div className="sidebar-brand-text">
              <div className="sidebar-brand-name" title={businessName}>{businessName}</div>
              <div className="sidebar-brand-sub">Cotizador técnico</div>
            </div>
          )}
          <button
            type="button"
            className="sidebar-toggle"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? "Expandir menú" : "Colapsar menú"}
            title={collapsed ? "Expandir" : "Colapsar"}
          >
            {collapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
          </button>
        </div>

        <div className="sidebar-section">
          {orgs.length > 1 && !collapsed && (
            <select className="sidebar-org" aria-label="Negocio activo" value={org?.id ?? ""} onChange={(e) => onSwitchOrg(e.target.value)}>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          <button type="button" className="sidebar-new" onClick={onNew} title={collapsed ? "Nueva cotización" : undefined} aria-label="Nueva cotización">
            <Plus size={18} aria-hidden="true" />
            {!collapsed && "Nueva cotización"}
          </button>
        </div>

        <nav className="sidebar-section sidebar-nav" aria-label="Navegación principal">
          {navItems.map(({ id, label, icon }) => {
            const NavIcon = icon;
            return (
            <button
              key={id}
              type="button"
              className="nav-item"
              aria-current={active === id ? "page" : undefined}
              onClick={() => go(id)}
              title={collapsed ? label : undefined}
              aria-label={collapsed ? label : undefined}
            >
              <NavIcon size={20} aria-hidden="true" style={{ flexShrink: 0 }} />
              {!collapsed && <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>}
            </button>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          {collapsed ? (
            <>
              <button type="button" className="nav-item" onClick={onRefresh} title="Recargar" aria-label="Recargar"><RefreshCw size={20} aria-hidden="true" /></button>
              <button type="button" className="nav-item" onClick={onLogout} title="Cerrar sesión" aria-label="Cerrar sesión"><LogOut size={20} aria-hidden="true" /></button>
            </>
          ) : (
            <>
              <button type="button" className="sidebar-account" onClick={() => setAccountOpen((v) => !v)} aria-expanded={accountOpen}>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{userName}</span>
                  <span style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,.55)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {profile.fullName ? profile.email : isAdmin ? "Admin" : ""}
                  </span>
                </span>
                <ChevronDown size={16} aria-hidden="true" style={{ flexShrink: 0, transition: "transform .2s", transform: accountOpen ? "rotate(180deg)" : "none" }} />
              </button>
              {accountOpen && (
                <>
                  <div style={{ position: "fixed", inset: 0, zIndex: 10 }} onClick={() => setAccountOpen(false)} aria-hidden="true" />
                  <div className="sidebar-menu" role="menu">
                    <button type="button" role="menuitem" className="nav-item" onClick={() => { setAccountOpen(false); onRefresh(); }}>
                      <RefreshCw size={16} aria-hidden="true" /> Recargar
                    </button>
                    <button type="button" role="menuitem" className="nav-item nav-item--danger" onClick={() => { setAccountOpen(false); onLogout(); }}>
                      <LogOut size={16} aria-hidden="true" /> Cerrar sesión
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </aside>

      <div className="app-content">
        <main className="app-main">{children}</main>
      </div>
    </div>
  );
}
