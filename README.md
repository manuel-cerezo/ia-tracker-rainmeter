# IA-Tracker para Rainmeter

Widget de escritorio para Windows que muestra cuánto te queda de tus cuotas de
**Claude**, **Codex** y **OpenCode Go**, cuándo se reinicia cada ventana y los
tokens que has gastado cada día durante los últimos 30 días.

Todo se lee en tu propio equipo: las sesiones locales de cada herramienta y,
para las cuotas, las mismas credenciales que ya guardan Claude Code y Codex al
iniciar sesión. El recolector solo lee esas credenciales; no las modifica, no
las registra y no las envía a ningún sitio salvo a la API del propio proveedor.

Incluye también un **CLI** (`ia-tracker`) que funciona en Windows, macOS y
Linux sin Rainmeter: resumen en la terminal, coste estimado por modelo,
exportación a JSON y un informe HTML con un mapa de calor diario. Ver
[Informe y coste con el CLI](#informe-y-coste-con-el-cli).

La historia de cómo está hecho, con el detalle de los anillos, el gráfico y el
hover: [Cómo hice el widget de Rainmeter «IA-Tracker»](https://manuelcerezo.com/blog/widget-rainmeter-ia-tracker).

## Qué muestra

- Un anillo por proveedor con el porcentaje libre de la ventana más ajustada.
- Porcentaje libre y cuenta atrás de las ventanas de 5 horas, semanal y (en
  OpenCode Go) mensual. Al pasar el ratón por una fila verás la fecha exacta.
- Los *banked resets* de Codex, cuando tienes alguno disponible.
- Un gráfico de barras apiladas con los tokens de los últimos 30 días, con el
  detalle de cada día al pasar el ratón.
- Arriba, el total de tokens de hoy, 7 y 30 días y, si se conoce, lo que
  costaría ese uso a precio de API.
- Una fila por equipo con lo que ha gastado cada uno (ver
  [Varios equipos](#varios-equipos)).
- Un aviso de «ritmo alto» si vas gastando la cuota más rápido de lo que avanza
  la ventana.

## Requisitos

- Windows con [Rainmeter](https://www.rainmeter.net/) 4.5 o posterior (incluye
  el plugin RunCommand).
- [Node.js](https://nodejs.org/) 22.13 o posterior. Con Node 24 también se leen
  las sesiones archivadas de Codex comprimidas con zstd.
- Al menos una de estas herramientas con la sesión iniciada:
  - **Claude Code** con una suscripción (Pro o Max): `claude` y luego `/login`.
  - **Codex** con una cuenta de ChatGPT: `codex login`.
  - **OpenCode** (y OpenCode Go para la cuota).

Las tarjetas de las herramientas que no uses se quedan en «-».

## Instalación

Con el instalador: genera el paquete con `npm run build:rmskin` (o descárgalo
de una release cuando la haya) y ábrelo con doble clic. Rainmeter copia la skin
y la carga. Después sigue desde el paso 2.

A mano:

1. Copia la carpeta `IA-Tracker` en `Documentos\Rainmeter\Skins\`.
2. Añade los logos en `IA-Tracker\@Resources\logos\` (opcional; ver
   [`logos/README.md`](IA-Tracker/@Resources/logos/README.md)).
3. Si `node` no está en el `PATH`, edita `NodePath` en la sección
   `[Variables]` de `IA-Tracker.ini` con la ruta completa a `node.exe`.
4. En Rainmeter, **Refresh all** y carga `IA-Tracker\IA-Tracker.ini`.

El recolector se ejecuta al cargar la skin y luego cada 5 minutos; el botón
«Refrescar» lo lanza a mano. Para comprobarlo desde una terminal:

```sh
node "IA-Tracker/@Resources/ia-usage.mjs"
```

Imprime las mismas líneas que escribe en `@Resources\vars.txt`: solo números,
fechas de reinicio y la hora de la última lectura.

## Ocultar y mostrar

Windows 11 ya no deja meter un widget dentro de la barra de tareas (las
*deskbands* desaparecieron), así que IA-Tracker funciona como un panel que se
muestra y se oculta:

- **Botón «–»** en la esquina superior derecha: oculta el widget con un
  fundido. Sigue funcionando por detrás y actualizándose.
- **Acceso directo** que alterna mostrar y ocultar, con el icono del widget y
  el atajo **Ctrl+Alt+I**. Créalo con el script incluido, desde la carpeta de
  la skin ya instalada:

  ```powershell
  powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\Documents\Rainmeter\Skins\IA-Tracker\@Resources\crear-acceso-directo.ps1"
  ```

  El script busca `Rainmeter.exe` en el registro y en Program Files, y crea
  `IA-Tracker.lnk` en el menú Inicio con `Rainmeter.exe [!ToggleFade "IA-Tracker"]`.
  Con una instalación portable, pásale `-RainmeterPath "...\Rainmeter.exe"`;
  para otro atajo, `-Hotkey "CTRL+ALT+U"`, y sin atajo, `-NoHotkey`.
- **Anclarlo a la barra de tareas**: busca «IA-Tracker» en el menú Inicio,
  clic derecho y **Anclar a la barra de tareas**. Windows 11 no permite
  hacerlo desde un script. Un clic en el icono anclado muestra u oculta el
  widget.

Para que el widget arranque oculto y solo aparezca con el acceso directo, pon
`StartHidden=1` en la sección `[Variables]` de `IA-Tracker.ini` y refresca la
skin. Viene desactivado (`StartHidden=0`) para que, al instalarlo, lo veas a
la primera. Créate antes el acceso directo: si lo ocultas sin él, vuelve a
mostrarlo con `"C:\Program Files\Rainmeter\Rainmeter.exe" [!Show "IA-Tracker"]`.

**Posición Z recomendada: «Topmost»**, en el menú contextual del widget
(*Settings > Position*). Visible queda delante del resto de ventanas, pero ya
no se impone sobre los juegos y vídeos a pantalla completa como hace
«Stay topmost».

Si lanzas bangs de Rainmeter desde una terminal o un agente aislado (*sandbox*),
pueden abrir una instancia nueva de Rainmeter en lugar de hablar con la que ya
está en marcha. Ejecútalos fuera del sandbox.

## Cuota de OpenCode Go

La app de OpenCode expone sus límites en un servidor local cuyo puerto cambia
en cada arranque. El recolector busca los puertos de `opencode.exe` con
`tasklist` y `netstat` y consulta `/api/experimental/usage/limits`. Ese servidor
pide la contraseña con la que lo arrancaste: ponla en la variable de entorno
`OPENCODE_PASSWORD` o, mejor, en un fichero privado cuya ruta indiques en
`OPENCODE_PASSWORD_FILE`. También puedes copiar
`@Resources\.env.example` como `@Resources\.env`. Ese fichero está en
`.gitignore`: no lo compartas.

Sin contraseña, la tarjeta de OpenCode muestra los tokens de hoy y de los
últimos 7 días en lugar de la cuota.

## De dónde sale cada dato

| Dato | Fuente |
| --- | --- |
| Cuota de Claude (5 h y semanal) | `GET https://api.anthropic.com/api/oauth/usage` con el login de `~/.claude/.credentials.json` |
| Cuota de Codex y *banked resets* | `GET https://chatgpt.com/backend-api/codex/usage` con el token de `~/.codex/auth.json` |
| Cuota de OpenCode Go | Servidor local de OpenCode, `/api/experimental/usage/limits` |
| Tokens de Claude | `~/.claude/projects/**/*.jsonl` |
| Tokens de Codex | `~/.codex/sessions` y `~/.codex/archived_sessions` |
| Tokens de OpenCode | Columnas numéricas de `~/.local/share/opencode/opencode.db` |

Los endpoints de cuota de Claude y Codex son internos: no son APIs públicas y
pueden cambiar o dejar de funcionar sin aviso. Si una lectura falla, esa fila
se queda en «-» y el resto sigue funcionando. Si la cuota de Claude no aparece,
vuelve a iniciar sesión en Claude Code; si es la de Codex, ejecuta `codex login`.

Los días se cuentan en Europe/Madrid, incluidos los cambios de hora. Para usar
otra zona, pon `IA_TRACKER_TZ` en `@Resources\.env` (una zona IANA como
`America/Mexico_City`, o `system` para la del equipo). Hoy y los últimos 7 y
30 días usan ese mismo calendario.

## Varios equipos

Si usas las herramientas en más de un equipo y tienes una web que reúne sus
datos en un JSON (por ejemplo, un Worker que recibe lo que manda cada equipo),
el widget puede leerla en lugar de las sesiones locales. Pon en
`@Resources\.env`:

```ini
IA_TRACKER_API_URL=https://ejemplo.com/api/ai/usage
IA_TRACKER_DEVICES=pc-casa|Sobremesa|este PC|180; servidor|Servidor||45
```

Cada equipo va como `id|Nombre|nota|minutos`. Los minutos son el tiempo sin
datos nuevos a partir del cual el equipo se muestra como apagado: con el
último dato que llegó y su hora, en gris, nunca como cero. Si la web no
responde, el widget conserva lo último que leyó y avisa de que no hay conexión.
El formato que espera está descrito al principio de
`@Resources\ia-usage-api.mjs`.

Las cuotas siguen siendo de tu cuenta, no de cada equipo. Los nombres de las
ventanas salen de su duración (5 h, Semana o Mes), no de la etiqueta que manda
el proveedor.

## Informe y coste con el CLI

`ia-tracker` lee las mismas sesiones locales que el widget, más las de
**Gemini CLI**, y no necesita Rainmeter ni credenciales: solo lee tokens, la
hora y el nombre del modelo. Nunca el texto de los mensajes, las rutas de los
proyectos ni los ids de sesión. Necesita Node 22.13 o posterior.

```sh
# Sin instalar nada, desde GitHub
npx github:manuel-cerezo/ia-tracker-rainmeter

# O desde un clon del repo
node cli/bin/ia-tracker.mjs
```

| Orden | Qué hace |
| --- | --- |
| `ia-tracker` | Resumen por herramienta (hoy, 7 y 30 días) y por modelo, con coste estimado |
| `ia-tracker daily` | Tokens por día y herramienta |
| `ia-tracker html --open` | Informe `ia-tracker.html` con un mapa de calor de los últimos 365 días |
| `ia-tracker json -o uso.json` | Agregados diarios en JSON (esquema `ia-tracker/usage@1`) |

Opciones comunes: `--days N`, `--tz Europe/Madrid` (por defecto la del
sistema), `--providers claude,codex`, `--prices mi-tabla.json` y `--demo`
para ver el informe con datos inventados.

El **coste** es una estimación a precio de lista de la API, con la tabla de
[`cli/src/prices.json`](cli/src/prices.json): lo que costarían esos tokens
pagando por uso, no lo que pagas con una suscripción. Los modelos que no están
en la tabla cuentan tokens pero no coste, y se listan aparte. Para corregir o
ampliar precios, pasa `--prices` con un JSON en el mismo formato o con el de
[LiteLLM](https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json).
Si OpenCode ya trae el coste de una respuesta, se usa ese.

| Herramienta | Fuente |
| --- | --- |
| Claude Code | `~/.claude/projects/**/*.jsonl` (o `CLAUDE_CONFIG_DIR`) |
| Codex | `~/.codex/sessions` y `archived_sessions` (o `CODEX_HOME`) |
| OpenCode | `~/.local/share/opencode/opencode.db` (o `OPENCODE_DB_PATH`) |
| Gemini CLI | `~/.gemini/tmp/*/chats/*.json` (o `GEMINI_DIR`) |

Pruebas: `npm test` (usa datos inventados en un directorio temporal). Las
ideas para las siguientes versiones están en [docs/ROADMAP.md](docs/ROADMAP.md).

## Estructura

```text
IA-Tracker/
├── IA-Tracker.ini         la skin: medidas y meters
└── @Resources/
    ├── ia-usage.mjs       recolector (Node): escribe vars.txt
    ├── ia-usage-api.mjs   modo «varios equipos»: lee una web en lugar del equipo
    ├── vars-format.mjs    formato de vars.txt, común a los dos modos
    ├── update.lua         lee vars.txt y pinta la skin
    ├── crear-acceso-directo.ps1  acceso directo para mostrar u ocultar
    ├── ia-tracker.ico     icono del acceso directo
    ├── .env.example       configuración opcional
    └── logos/             PNG de cada proveedor (no incluidos)
cli/
├── bin/ia-tracker.mjs     el CLI
├── src/                   recolectores, precios, agregado, HTML y terminal
└── test/                  pruebas con datos inventados (node --test)
tools/build-rmskin.mjs     empaqueta la skin como .rmskin
docs/ROADMAP.md            ideas priorizadas
```

## Licencia

[MIT](LICENSE).
