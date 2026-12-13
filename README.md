# Cotizador Tecnico

Aplicacion web para crear, editar, duplicar, previsualizar y exportar cotizaciones en PDF, con persistencia en Supabase.

## Stack

- React 19 + Vite 8
- Supabase (`@supabase/supabase-js`)
- ESLint 9

## Requisitos

- Node.js 20+
- pnpm 9+
- Proyecto Supabase configurado con las tablas/vistas/rpc que usa `src/lib/supabase.js`

## Instalacion

1. Instala dependencias:

```bash
pnpm install
```

2. Crea un archivo `.env` en la raiz del proyecto (`cotizador-tecnico/`) con:

```env
VITE_SUPABASE_URL=https://TU-PROYECTO.supabase.co
VITE_SUPABASE_ANON_KEY=TU_SUPABASE_ANON_KEY
# Opcional: URL a la que vuelven los correos de recuperacion / acceso
VITE_AUTH_REDIRECT_URL=https://tu-dominio.cl
```

3. Ejecuta las migraciones de `supabase/migrations/` en Supabase → SQL Editor, en orden.
   - `20261014_fase0_save_quote.sql`: guardado transaccional de cotizaciones (`save_quote`).
   - `20261015_fase1_negocios.sql`: "Mi negocio" (multi-tenant). Crea `organizations` y
     `organization_members`, mueve cotizaciones, clientes y emisor a un negocio por usuario,
     numeracion por negocio y RLS por pertenencia. Requiere la version de la app de esta rama.

## Scripts

- Desarrollo: `pnpm run dev`
- Build de produccion: `pnpm run build`
- Preview del build: `pnpm run preview`
- Lint: `pnpm run lint`

## Estructura del proyecto

```text
src/
  App.jsx                    estado global, sesion y navegacion entre pantallas
  main.jsx                   punto de entrada (importa index.css)
  index.css                  estilos globales, hover y tamanos tactiles
  components/
    common/Atoms.jsx         Sec, F2, TR, Btn, IB
    common/TaxModePicker.jsx tipo de impuesto del negocio
    views/
      ListView.jsx           listado de cotizaciones
      EditorView.jsx         crear / editar cotizacion
      PreviewView.jsx        vista previa del documento
      SettingsView.jsx       datos del emisor
      ClientsView.jsx        clientes
      AdminView.jsx          usuarios (solo admin)
      LoginView.jsx          inicio de sesion
      ResetPasswordView.jsx  nueva contrasena tras el correo de recuperacion
      OnboardingView.jsx     crear "Mi negocio" en el primer ingreso
  constants/ui.js            colores, etiquetas y estilos base
  hooks/useResponsiveLayout.js
  lib/supabase.js            acceso a datos
  utils/
    format.js                fechas (hora local), montos, escapeHtml, safeUrl
    pdfDoc.js                plantilla del PDF (pdfmake, sin DOM: sirve tambien en Node)
    pdf.js                   genera el PDF en el navegador y lo descarga / comparte
    quoteFactory.js          cotizacion / item vacios
    drafts.js                borradores locales por usuario
    image.js                 reduce el logo antes de guardarlo
  assets/fonts/              fuente Barlow para el PDF (licencia OFL)
  components/views/OAuthConsentView.jsx  autorizar a Claude / ChatGPT (/oauth/consent)
  lib/quoteMappers.js        conversion filas <-> objetos (compartido con el servidor MCP)
api/                         funciones de Vercel: /api/mcp y metadatos OAuth
server/mcp/                  servidor MCP: autenticacion, datos, herramientas y PDF
supabase/migrations/         SQL a ejecutar en Supabase
```

## Servidor MCP (Claude, ChatGPT y otros)

La app expone un servidor MCP en `https://<tu-dominio>/api/mcp` para crear y consultar
cotizaciones desde asistentes de IA. Cada persona se conecta con su propia cuenta
(OAuth 2.1 de Supabase Auth) y las politicas RLS por negocio siguen aplicando.

Herramientas: `listar_negocios`, `buscar_clientes`, `listar_cotizaciones`, `ver_cotizacion`,
`crear_cotizacion`, `cambiar_estado` y `obtener_pdf`. `crear_cotizacion` exige estado, fecha de
emision y validez, y su descripcion le pide al modelo confirmarlos con el usuario antes de crearla.
No hay herramientas para borrar.

### Configuracion (una vez)

1. **Supabase → Authentication → OAuth Server**: activar el servidor OAuth 2.1, activar el
   registro dinamico de clientes (*Dynamic OAuth Apps*) y poner como *Authorization Path*
   `/oauth/consent`. El *Site URL* debe ser el dominio de la app.
2. **Supabase → Authentication → URL Configuration**: agregar `https://<tu-dominio>/oauth/consent`
   a las *Redirect URLs* (lo usa el enlace magico desde la pantalla de autorizacion).
3. **Vercel**: el servidor reutiliza `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`
   (o `SUPABASE_URL` / `SUPABASE_ANON_KEY` si prefieres separarlas). Opcional: `MCP_PUBLIC_URL`
   si el dominio publico no es el que llega en la peticion.

### Conectar

- **Claude**: agregar un conector personalizado con la URL `https://<tu-dominio>/api/mcp`.
- **ChatGPT**: con el modo desarrollador activo, crear un conector con la misma URL y
  autenticacion OAuth.

En ambos casos se abre `/oauth/consent`: inicias sesion en el cotizador y pulsas *Autorizar*.

## Evitar que Supabase pause el proyecto (plan gratuito)

Supabase pausa los proyectos gratuitos con poca actividad en la base durante una semana.
Un cron de Vercel (`crons` en `vercel.json`) llama a `/api/keepalive` todos los dias a las
13:17 UTC (10:17 en Chile en horario de verano) y hace una consulta minima a la base.

- No requiere configuracion: usa las mismas variables de Supabase del resto de la app.
- Opcional: define `CRON_SECRET` en Vercel para que solo el cron pueda llamar la ruta.
- Para revisarlo: Vercel → proyecto → Settings → Cron Jobs (ahi se puede ejecutar a mano).

## Modelo de datos

- **Negocio** (`organizations`): quien emite las cotizaciones (un independiente o una pyme).
  Tiene nombre, tipo de impuesto, prefijo y su propio correlativo.
- **Miembros** (`organization_members`): usuarios del negocio con rol `owner`, `editor` o `viewer`.
- **Clientes, cotizaciones y emisor** pertenecen a un negocio (`org_id`).

## Flujo principal

1. Cargar los negocios del usuario (si no tiene, se pide crear uno) y luego cotizaciones, clientes y emisor del negocio activo.
2. Crear o editar una cotizacion desde el editor.
3. Guardar: `save_quote` guarda cotizacion + items en una transaccion y asigna el numero (solo al crear).
4. Generar PDF tras guardar o desde la vista previa.

## Notas

- La fuente Barlow se carga desde Google Fonts en `index.html`.
- El PDF se genera en el navegador y puede ser bloqueado por pop-up blockers (la app avisa).
- Todo texto que entra al PDF se escapa (`escapeHtml`) y los enlaces solo aceptan `http(s)` (`safeUrl`).
