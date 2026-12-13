/* Pantalla de consentimiento OAuth: aquí llega el usuario cuando conecta el
   cotizador desde Claude, ChatGPT u otro cliente MCP. Supabase Auth la abre en
   /oauth/consent?authorization_id=… (ver "Authorization Path" en Supabase). */

import { useEffect, useState } from "react";
import { Btn, Sec } from "../common/Atoms";
import { C, F } from "../../constants/ui";
import LoginView from "./LoginView";
import {
  approveOAuthAuthorization,
  denyOAuthAuthorization,
  getOAuthAuthorization,
  getSession,
  onAuthStateChange,
  resendSignupVerification,
  sendMagicLink,
  sendPasswordRecovery,
  signIn,
  signOut,
} from "../../lib/supabase";

const SCOPE_LABELS = {
  openid: "Confirmar tu identidad",
  email: "Ver tu correo",
  profile: "Ver tu nombre de perfil",
  phone: "Ver tu teléfono",
};

function Shell({ children }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px", background: "linear-gradient(180deg, #f4f4f4 0%, #e5e5e5 100%)", fontFamily: F }}>
      <div style={{ width: "100%", maxWidth: 440 }}>{children}</div>
    </div>
  );
}

function Spinner() {
  return (
    <Shell>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <div style={{ width: 40, height: 40, border: "3px solid #ddd", borderTopColor: "#000", borderRadius: "50%", animation: "spin .8s linear infinite" }} role="status" aria-label="Cargando" />
      </div>
    </Shell>
  );
}

export default function OAuthConsentView() {
  const authorizationId = new URLSearchParams(window.location.search).get("authorization_id");
  const [session, setSession] = useState(undefined);
  const [details, setDetails] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getSession()
      .then((s) => active && setSession(s))
      .catch(() => active && setSession(null));
    const { data: { subscription } } = onAuthStateChange((_event, s) => active && setSession(s));
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session || !authorizationId) return;
    let cancelled = false;
    getOAuthAuthorization(authorizationId)
      .then((data) => {
        if (cancelled) return;
        // Ya autorizado antes: Supabase devuelve directo la URL de regreso.
        if (data?.redirect_url) window.location.assign(data.redirect_url);
        else setDetails(data);
      })
      .catch((err) => !cancelled && setError(err.message || "La solicitud de autorización no es válida o expiró."));
    return () => {
      cancelled = true;
    };
  }, [session, authorizationId]);

  const decide = async (approve) => {
    setBusy(true);
    setError("");
    try {
      const data = approve ? await approveOAuthAuthorization(authorizationId) : await denyOAuthAuthorization(authorizationId);
      window.location.assign(data.redirect_url);
    } catch (err) {
      setError(err.message || "No se pudo completar la autorización.");
      setBusy(false);
    }
  };

  if (!authorizationId) {
    return (
      <Shell>
        <Sec>
          <h1 style={{ fontSize: 20, color: C.black, marginBottom: 8 }}>Enlace incompleto</h1>
          <p style={{ fontSize: 14, color: C.gray }}>Falta el identificador de autorización. Vuelve a conectar el cotizador desde la app de IA.</p>
        </Sec>
      </Shell>
    );
  }

  if (session === undefined) return <Spinner />;

  if (!session) {
    const here = window.location.href;
    return (
      <LoginView
        onSubmit={({ email, password }) => signIn(email, password)}
        onRecoverPassword={(email) => sendPasswordRecovery(email.trim())}
        onSendMagicLink={(email) => sendMagicLink(email.trim(), here)}
        onResendVerification={(email) => resendSignupVerification(email.trim())}
      />
    );
  }

  if (!details && !error) return <Spinner />;

  const clientName = details?.client?.name || "Una aplicación";
  const scopes = (details?.scope || "").split(" ").filter(Boolean);

  return (
    <Shell>
      <div style={{ marginBottom: 18 }}>
        <p style={{ fontSize: 11, fontWeight: 700, color: C.gray, letterSpacing: ".9px", textTransform: "uppercase", marginBottom: 8 }}>
          Cotizador técnico
        </p>
        <h1 style={{ fontSize: 28, lineHeight: 1.1, color: C.black, letterSpacing: "-.5px" }}>
          {details ? `${clientName} quiere conectarse a tu cuenta` : "No se pudo continuar"}
        </h1>
      </div>

      <Sec>
        {details && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
              {details.client?.logo_uri && (
                <img src={details.client.logo_uri} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: "contain", background: "#f4f4f4" }} />
              )}
              <div style={{ minWidth: 0 }}>
                <p style={{ fontSize: 15, fontWeight: 700, color: C.black }}>{clientName}</p>
                {details.client?.uri && <p style={{ fontSize: 12, color: C.gray, overflow: "hidden", textOverflow: "ellipsis" }}>{details.client.uri}</p>}
              </div>
            </div>

            <p style={{ fontSize: 14, color: C.black, lineHeight: 1.6, marginBottom: 10 }}>
              Podrá actuar como <strong>{details.user?.email || session.user?.email}</strong> en el cotizador:
            </p>
            <ul style={{ fontSize: 13, color: C.gray, lineHeight: 1.7, paddingLeft: 18, marginBottom: 12 }}>
              <li>Ver tus negocios, clientes y cotizaciones.</li>
              <li>Crear cotizaciones y cambiar su estado (si tu rol lo permite).</li>
              <li>Generar el PDF de tus cotizaciones.</li>
              {scopes.filter((s) => SCOPE_LABELS[s]).map((s) => <li key={s}>{SCOPE_LABELS[s]}.</li>)}
            </ul>
            <p style={{ fontSize: 12, color: C.gray, lineHeight: 1.6, marginBottom: 16 }}>
              Las herramientas del cotizador no permiten borrar cotizaciones ni cambiar los datos de tu negocio. Puedes quitar el acceso cuando quieras desde la app de IA.
            </p>
          </>
        )}

        {error && (
          <div role="alert" style={{ background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca", padding: "10px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14 }}>
            {error}
          </div>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {details && (
            <>
              <Btn s onClick={() => decide(true)} disabled={busy} style={{ flex: "1 1 140px" }}>Autorizar</Btn>
              <Btn onClick={() => decide(false)} disabled={busy} style={{ flex: "1 1 140px" }}>Rechazar</Btn>
            </>
          )}
          <Btn onClick={() => signOut().catch(() => {})} disabled={busy} style={{ flex: "1 1 100%" }}>
            No soy {session.user?.email} · cambiar de cuenta
          </Btn>
        </div>
      </Sec>
    </Shell>
  );
}
