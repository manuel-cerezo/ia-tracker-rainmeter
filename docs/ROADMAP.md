# Hoja de ruta

Objetivo: que cualquiera pueda instalar IA-Tracker y ver **su** uso y gasto de
agentes de IA, sin depender del servidor de nadie. La referencia de mercado es
[tokens.micr.dev](https://tokens.micr.dev) («Harnesses · Daily Usage»): uso
diario por herramienta y modelo, con entrada, salida y caché, y una pestaña de
coste.

Las ideas están ordenadas por valor y esfuerzo. «Hecho» indica lo que ya está
en esta rama.

## Hecho en la primera versión

| Idea | Qué hay |
| --- | --- |
| Recolector local empaquetado | CLI `ia-tracker` sin dependencias (`cli/`). Se ejecuta con `npx github:manuel-cerezo/ia-tracker-rainmeter` sin publicar nada en npm. |
| Modo 100 % local | `ia-tracker html` genera un informe autocontenido con un mapa de calor diario por herramienta; `ia-tracker json` exporta los agregados. Nada sale del equipo. |
| Coste estimado por modelo | Tabla editable (`cli/src/prices.json`) con prefijos de modelo, caché de 5 min y 1 h y modo rápido. Admite `--prices` con una tabla propia o la de LiteLLM. Los modelos sin precio se marcan, nunca cuentan como 0 $. |
| Más proveedores | Gemini CLI, además de Claude Code, Codex y OpenCode. |
| Instalador de Rainmeter | `npm run build:rmskin` crea `dist/IA-Tracker_<versión>.rmskin` con solo los ficheros versionados. |
| Zona horaria | `IA_TRACKER_TZ` en el widget y `--tz` en el CLI (antes, siempre Europe/Madrid). |
| Datos de ejemplo | `--demo` genera uso inventado para probar y hacer capturas sin enseñar el propio. |

## Siguiente: mucho valor, poco esfuerzo

1. **Publicar en npm** (`npx ia-tracker`): quitar `"private": true`, comprobar
   que el nombre está libre y añadir CI (GitHub Actions) con `npm test` en
   Windows, macOS y Linux.
2. **Release con el `.rmskin` adjunto**: un workflow que, al crear una etiqueta
   `v*`, ejecute los tests, construya el `.rmskin` y lo suba a la release.
3. **Barra de menú en macOS y Linux reutilizando el CLI**: `ia-tracker bar`
   con salida para [SwiftBar](https://github.com/swiftbar/SwiftBar)/xbar
   (macOS) y JSON para Waybar/Polybar (Linux). Es un formateador más sobre el
   mismo agregado.
4. **Coste en el widget**: que `ia-usage.mjs` importe los recolectores del CLI
   (o que el CLI tenga una salida `vars`) para unificar el código y mostrar
   «≈ $ hoy» y por modelo en la skin.
5. **`ia-tracker prices --update`**: descargar la tabla pública de LiteLLM y
   guardarla en caché local para no depender de actualizar el repo.
6. **Más proveedores con formato local conocido**: Qwen Code (derivado de
   Gemini CLI, `~/.qwen/tmp`), Cline/Roo/Kilo (tareas en el `globalStorage` de
   VS Code con `tokensIn`, `tokensOut` y `cost`), Droid, Pi y Amp. Cada uno es
   un recolector de ~40 líneas con su prueba.

## Después: mucho valor, esfuerzo medio

7. **Alertas de cuota**: notificación del sistema cuando a la ventana de 5 h le
   quede menos de un umbral o el ritmo proyecte agotarla antes del reinicio.
   En Windows, desde el propio widget o con una tarea programada del CLI
   (`ia-tracker watch`).
8. **Cuotas en el CLI** (`ia-tracker quota`): mover la lectura de cuotas del
   widget a un módulo compartido. Ojo: los endpoints de Claude y Codex son
   internos y pueden cambiar; deben seguir siendo opcionales.
9. **Publicar en tu propio Cloudflare**: plantilla `deploy/cloudflare/`
   (Worker + KV o D1) con `wrangler deploy`, y `ia-tracker sync --url …
   --token-file …` en una tarea programada (Programador de tareas, launchd o
   systemd). Solo sube los agregados diarios del JSON `ia-tracker/usage@1`,
   nunca rutas ni textos. Es lo que hoy hacen `sync-codex-usage.mjs` y la
   página /ai, pero generalizado y sin datos de nadie dentro.
10. **Tarea programada local**: `ia-tracker schedule install` que regenere el
    HTML cada N minutos, para tener el informe siempre al día sin servidor.
11. **Tarjeta SVG** (`ia-tracker svg`): el mapa de calor como imagen para el
    README de GitHub o un perfil. Muy compartible.
12. **Valor de la suscripción**: comparar el coste API equivalente del mes con
    el precio del plan (Pro, Max, Plus…) que indique el usuario.

## Más adelante: esfuerzo alto o dudoso

13. **Übersicht** (macOS) o una app de bandeja multiplataforma (Tauri) que
    replique el widget de Rainmeter.
14. **Cursor**: no guarda tokens en local; habría que usar su API de uso con la
    sesión del navegador. Frágil y delicado con las credenciales.
15. **Ranking o perfiles públicos opcionales** al estilo tokens.micr.dev. Exige
    cuentas, moderación y una política de privacidad clara.
