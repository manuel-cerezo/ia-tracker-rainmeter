# IA-Tracker para Rainmeter

Widget de escritorio para Windows que muestra cuánto te queda de tus cuotas de
**Claude**, **Codex** y **OpenCode Go**, cuándo se reinicia cada ventana y los
tokens que has gastado cada día durante los últimos 30 días.

Todo se lee en tu propio equipo: las sesiones locales de cada herramienta y,
para las cuotas, las mismas credenciales que ya guardan Claude Code y Codex al
iniciar sesión. El recolector solo lee esas credenciales; no las modifica, no
las registra y no las envía a ningún sitio salvo a la API del propio proveedor.

La historia de cómo está hecho, con el detalle de los anillos, el gráfico y el
hover: [Cómo hice el widget de Rainmeter «IA-Tracker»](https://manuelcerezo.com/blog/widget-rainmeter-ia-tracker).

## Qué muestra

- Un anillo por proveedor con el porcentaje libre de la ventana más ajustada.
- Porcentaje libre y cuenta atrás de las ventanas de 5 horas, semanal y (en
  OpenCode Go) mensual. Al pasar el ratón por una fila verás la fecha exacta.
- Los *banked resets* de Codex, cuando tienes alguno disponible.
- Un gráfico de barras apiladas con los tokens de los últimos 30 días, con el
  detalle de cada día al pasar el ratón.
- La franja de hoy y un aviso de «ritmo alto» si vas gastando la cuota más
  rápido de lo que avanza la ventana.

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

Los días se cuentan siempre en Europe/Madrid, incluidos los cambios de hora.
Hoy y los últimos 7 y 30 días usan ese mismo calendario.

## Estructura

```text
IA-Tracker/
├── IA-Tracker.ini         la skin: medidas y meters
└── @Resources/
    ├── ia-usage.mjs       recolector (Node): escribe vars.txt
    ├── update.lua         lee vars.txt y pinta la skin
    ├── crear-acceso-directo.ps1  acceso directo para mostrar u ocultar
    ├── ia-tracker.ico     icono del acceso directo
    ├── .env.example       configuración opcional
    └── logos/             PNG de cada proveedor (no incluidos)
```

## Licencia

[MIT](LICENSE).
