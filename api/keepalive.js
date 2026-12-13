// Mantiene activo el proyecto de Supabase (plan gratuito): Supabase pausa los
// proyectos con poca actividad en la base durante una semana. Vercel llama a
// esta ruta una vez al día (ver "crons" en vercel.json) y hace una consulta
// mínima a la base de datos.
import { supabaseEnv } from "../server/mcp/auth.js";

export async function GET(request) {
  // Si CRON_SECRET está configurado en Vercel, solo el cron de Vercel puede llamar.
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }

  const { url, anonKey } = supabaseEnv();
  const started = Date.now();
  try {
    // Consulta real a Postgres vía la API REST. Con la clave pública las
    // políticas RLS no devuelven filas, pero la consulta se ejecuta igual.
    const res = await fetch(`${url}/rest/v1/organizations?select=id&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      cache: "no-store",
    });
    const body = { ok: res.ok, status: res.status, ms: Date.now() - started, at: new Date().toISOString() };
    if (!res.ok) console.error("[keepalive] Supabase respondió", res.status, await res.text().catch(() => ""));
    return Response.json(body, { status: res.ok ? 200 : 502, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[keepalive] no se pudo contactar a Supabase", err);
    return Response.json({ ok: false, error: "Sin conexión con Supabase" }, { status: 502 });
  }
}
