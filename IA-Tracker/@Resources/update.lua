-- IA-Tracker v3 - total, cuotas por servicio (anillo = % libre de la ventana mas ajustada),
-- grafico de 30 dias y una fila por equipo. Lee vars.txt (ver vars-format.mjs).
-- Solo ASCII en este fichero: Rainmeter puede leerlo como ANSI.
local v = {}
local dayTips = {}

local COL = {
  claude = "250,179,135",
  codex = "137,180,250",
  glm = "148,226,213",
  tintero = "203,166,247",
  text = "205,214,244",
  dim = "147,153,178",
  faint = "108,112,140",
  on = "166,227,161",
  warn = "249,226,175",
}
local SERVICE_COLS = { COL.claude, COL.codex, COL.glm, COL.tintero }
local SERVICE_NAMES = { "Claude", "Codex", "OpenCode", "Tintero" }
local QUOTA_STALE_MIN = 45
local MAX_DEVICES = 4
local DEV_Y0, DEV_ROW = 630, 46

local function fmt(n)
  n = tonumber(n) or 0
  if n >= 1e9 then
    local s = string.format("%.1f", n / 1e9):gsub("%.0$", "")
    return (s:gsub("%.", ",")) .. " B"
  end
  if n >= 1e6 then return string.format("%d", math.floor(n / 1e6 + 0.5)) .. " M" end
  if n >= 1e3 then return string.format("%d", math.floor(n / 1e3 + 0.5)) .. " k" end
  return tostring(math.floor(n))
end

local DIAS = { "dom", "lun", "mar", "mie", "jue", "vie", "sab" }
local MESES = { "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic" }
local function fechaES(epoch)
  local t = os.date("*t", epoch)
  return DIAS[t.wday] .. " " .. t.day .. " " .. MESES[t.month]
end

-- cuenta atras hasta un epoch
local function cd(epoch)
  local t = tonumber(epoch)
  if not t or t == 0 then return "-" end
  local diff = t - os.time()
  if diff <= 0 then return "ahora" end
  local d = math.floor(diff / 86400)
  local h = math.floor((diff % 86400) / 3600)
  local m = math.floor((diff % 3600) / 60)
  if d > 0 then return d .. "d " .. h .. "h" end
  if h > 0 then return h .. "h " .. m .. "m" end
  return m .. "m"
end

-- "43 min", "5 h 10 min", "2 d"
local function ago(minutes)
  minutes = math.max(0, math.floor(minutes))
  if minutes >= 1440 then return math.floor(minutes / 1440) .. " d" end
  if minutes >= 60 then
    local m = minutes % 60
    return math.floor(minutes / 60) .. " h" .. (m > 0 and (" " .. m .. " min") or "")
  end
  return minutes .. " min"
end

local function pct(left)
  local n = tonumber(left)
  if n == nil then return "-" end
  return string.format("%d%%", math.floor(n * 100 + 0.5))
end

local function setT(meter, txt) SKIN:Bang('!SetOption', meter, 'Text', txt) end
local function setO(meter, option, value) SKIN:Bang('!SetOption', meter, option, value) end
local function show(meter, visible) SKIN:Bang(visible and '!ShowMeter' or '!HideMeter', meter) end

local function parts(s, count)
  local out = {}
  local i = 0
  for n in string.gmatch(s or "", "[^,]+") do
    i = i + 1
    out[i] = tonumber(n) or 0
  end
  for k = 1, count do out[k] = out[k] or 0 end
  return out
end

-- anillo: valor = fraccion libre; a 0 se oculta
local function ringFrac(name, frac, color)
  frac = tonumber(frac) or 0
  SKIN:Bang('!SetOption', 'Calc' .. name .. 'Ring', 'Formula', string.format("%.4f", frac))
  SKIN:Bang('!UpdateMeasure', 'Calc' .. name .. 'Ring')
  setO('Ring' .. name, 'LineColor', color .. ",255")
  show('Ring' .. name, frac > 0.001)
end

-- ===== grafico 30 dias: barra apilada (claude, codex, opencode, tintero) en 90 px =====
local GRAPH_H = 90
local function dayBar(idx, p, max)
  local meter = 'Day' .. string.format("%02d", idx)
  local total = p[1] + p[2] + p[3] + p[4]
  local fecha = (idx == 30 and "hoy") or (idx == 29 and "ayer") or fechaES(os.time() - (30 - idx) * 86400)
  if total <= 0 then
    dayTips[idx] = fecha .. ": sin uso"
  else
    dayTips[idx] = string.format("%s - Claude %s / Codex %s / OpenCode %s / Tintero %s (total %s)",
      fecha, fmt(p[1]), fmt(p[2]), fmt(p[3]), fmt(p[4]), fmt(total))
  end
  local y = GRAPH_H
  local sc = GRAPH_H / math.max(1, max)
  for k = 1, 4 do
    local key = (k == 1) and 'Shape' or ('Shape' .. k)
    if p[k] > 0 then
      local h = math.max(1, math.floor(p[k] * sc + 0.5))
      y = y - h
      setO(meter, key, string.format('Rectangle 0,%d,18,%d | Fill Color %s,%d', y, math.max(1, h - 1), SERVICE_COLS[k], v.Offline == "1" and 115 or 255))
    else
      setO(meter, key, 'Rectangle 0,0,1,1 | Fill Color 0,0,0,0')
    end
  end
end

-- hover de las barras del grafico
function day(args)
  local idx = tonumber(args)
  local tip = (idx and dayTips[idx]) or ""
  setT('TxtDayInfo', tip ~= "" and tip or 'Pasa el raton por una barra para ver el detalle del dia')
  SKIN:Bang('!UpdateMeter', 'TxtDayInfo')
  SKIN:Bang('!Redraw')
end

-- ritmo: gasto de la ventana frente al tiempo que ha pasado de ella
local function pace()
  local worst = 0
  for _, prefix in ipairs({ "Claude", "Codex", "Open" }) do
    for i = 1, 3 do
      local l = tonumber(v[prefix .. 'W' .. i .. 'Left'])
      local r = tonumber(v[prefix .. 'W' .. i .. 'Reset'])
      local m = tonumber(v[prefix .. 'W' .. i .. 'Min'])
      if l and r and m and m > 0 and r > os.time() then
        local elapsed = 1 - (r - os.time()) / (m * 60)
        local over = (1 - l) - elapsed
        if over > worst then worst = over end
      end
    end
  end
  return worst
end

-- ===== tarjeta de un servicio =====
-- meter = nombre en el .ini (GLM para OpenCode), prefix = nombre en vars.txt
local function card(meter, prefix, label, color, offline)
  local lefts = {}
  local rows = 0
  for i = 1, 3 do
    local name = v[prefix .. 'W' .. i .. 'Name'] or ""
    local left = tonumber(v[prefix .. 'W' .. i .. 'Left'])
    if name ~= "" and left then
      rows = i
      lefts[#lefts + 1] = left
      local reset = tonumber(v[prefix .. 'W' .. i .. 'Reset'])
      local tip = (reset and reset > 0) and ("Se reinicia el " .. fechaES(reset) .. " a las " .. os.date("%H:%M", reset)) or "Sin reinicio pendiente"
      setT('Lbl' .. meter .. i, name)
      setT('Val' .. meter .. i, pct(left) .. "  -  " .. cd(reset))
      setO('Lbl' .. meter .. i, 'ToolTipText', tip)
      setO('Val' .. meter .. i, 'ToolTipText', tip)
      show('Lbl' .. meter .. i, true)
      show('Val' .. meter .. i, true)
    else
      show('Lbl' .. meter .. i, false)
      show('Val' .. meter .. i, false)
    end
  end

  local at = tonumber(v[prefix .. 'QuotaAt'])
  local age = at and (os.time() - at) / 60 or nil
  local stale = age ~= nil and age > QUOTA_STALE_MIN
  local shown = (offline or stale) and COL.faint or color
  local nameTxt, nameTip = label, ""
  if stale and not offline then
    nameTxt = label .. " (hace " .. ago(age) .. ")"
    nameTip = "Cuota sin actualizar desde hace " .. ago(age) .. ". Se muestra la ultima lectura buena."
  end
  setT('Name' .. meter, nameTxt)
  setO('Name' .. meter, 'ToolTipText', nameTip)
  setO('Name' .. meter, 'FontColor', shown .. ",255")
  setO('RingTxt' .. meter, 'FontColor', shown .. ",255")

  if #lefts == 0 then
    ringFrac(meter, 0, shown)
    setT('RingTxt' .. meter, "-")
    return rows
  end
  -- Rainmeter usa Lua 5.1: sin table.unpack
  local bind = lefts[1]
  for k = 2, #lefts do bind = math.min(bind, lefts[k]) end
  ringFrac(meter, bind, shown)
  setT('RingTxt' .. meter, pct(bind))
  return rows
end

-- ===== fila de un equipo =====
local function deviceRow(i, offline)
  local key = 'Dev' .. i
  local name = v[key .. 'Name'] or ""
  local at = tonumber(v[key .. 'At'])
  local limit = tonumber(v[key .. 'Limit']) or 0
  local age = at and (os.time() - at) / 60 or nil
  local off = (age == nil) or (limit > 0 and age > limit)
  local dim = off or offline
  local status
  if age == nil then
    status = "sin datos"
  elseif offline then
    status = "ultimo dato hace " .. ago(age)
  elseif off then
    status = "apagado - ultimo dato hace " .. ago(age)
  else
    status = "al dia - hace " .. ago(age)
  end

  local textCol = dim and COL.faint or COL.text
  setO('DevDot' .. i, 'Shape', string.format('Ellipse 4.5,4.5,4.5 | Fill Color %s,255 | StrokeWidth 0', dim and COL.faint or COL.on))
  setT('DevName' .. i, name)
  setO('DevName' .. i, 'FontColor', textCol .. ",255")
  setT('DevNote' .. i, v[key .. 'Note'] or "")
  setT('DevStatus' .. i, status)
  setO('DevStatus' .. i, 'FontColor', ((off and not offline) and COL.dim or COL.faint) .. ",255")
  setO('DevStatus' .. i, 'ToolTipText', at and ("Ultimo dato: " .. fechaES(at) .. " a las " .. os.date("%H:%M", at)) or "")
  -- Un equipo apagado no ha gastado 0 hoy: no se sabe.
  setT('DevT' .. i, (off and not offline) and "-" or fmt(v[key .. 'Today']))
  setT('DevW' .. i, fmt(v[key .. 'W']))
  setT('DevM' .. i, fmt(v[key .. 'M']))
  for _, m in ipairs({ 'DevT', 'DevW', 'DevM' }) do setO(m .. i, 'FontColor', textCol .. ",255") end

  -- barra del reparto de 30 dias por servicio
  local p = parts(v[key .. 'Parts'], 4)
  local total = p[1] + p[2] + p[3] + p[4]
  local width, x = 190, 0
  local tip = {}
  for k = 1, 4 do
    local shapeKey = (k == 1) and 'Shape' or ('Shape' .. k)
    if total > 0 and p[k] > 0 then
      local w = math.max(3, p[k] / total * width)
      setO('DevBar' .. i, shapeKey, string.format('Rectangle %d,0,%d,8,3 | Fill Color %s,%d | StrokeWidth 0', math.floor(x + 0.5), math.max(1, math.floor(w - 2 + 0.5)), SERVICE_COLS[k], dim and 100 or 255))
      x = x + w
      tip[#tip + 1] = SERVICE_NAMES[k] .. " " .. fmt(p[k])
    else
      setO('DevBar' .. i, shapeKey, 'Rectangle 0,0,1,1 | Fill Color 0,0,0,0 | StrokeWidth 0')
    end
  end
  setO('DevBar' .. i, 'ToolTipText', #tip > 0 and ("30 dias: " .. table.concat(tip, "  /  ")) or "Sin uso en 30 dias")
end

local lastContent = nil
local lastPaint = 0

function Update()
  local path = SELF:GetOption("VarsPath")
  local f = io.open(path, "r"); if not f then return end
  local content = f:read("*a")
  f:close()
  -- pinta solo si cambiaron los datos, o cada 60 s para refrescar cuentas atras y edades
  if content == lastContent and (os.time() - lastPaint) < 60 then return end
  lastContent = content
  lastPaint = os.time()
  v = {}
  for line in content:gmatch("[^\r\n]+") do
    local k, val = line:match("^([%w_]+)=(.*)$")
    if k then v[k] = val end
  end
  local offline = v.Offline == "1"

  -- ===== cabecera =====
  if offline then
    setT('TxtUpd', "Sin conexion - datos de las " .. (v.Updated or "?"))
    setO('TxtUpd', 'FontColor', COL.warn .. ",255")
    setO('TxtUpd', 'X', 740)
    show('TxtPace', false)
  else
    setT('TxtUpd', v.Updated or "")
    setO('TxtUpd', 'FontColor', COL.faint .. ",255")
    setO('TxtUpd', 'X', 560)
    show('TxtPace', true)
    local worst = pace()
    setT('TxtPace', worst > 0.05 and '|  RITMO ALTO' or '|  RITMO OK')
    setO('TxtPace', 'FontColor', (worst > 0.05 and COL.claude or COL.glm) .. ",255")
  end
  if v.InfoURL and v.InfoURL ~= "" then
    setT('LinkAi', (v.InfoURL:gsub("^https?://", ""):gsub("/$", "")))
    setO('LinkAi', 'ToolTipText', "Abrir " .. v.InfoURL)
    setO('LinkAi', 'LeftMouseUpAction', '["' .. v.InfoURL .. '"]')
  end

  -- ===== total =====
  local totalCol = (offline and COL.faint or COL.text) .. ",255"
  setT('TxtTotToday', fmt(v.TotalToday))
  setT('TxtTot7', fmt(v.Total7))
  setT('TxtTot30', fmt(v.Total30))
  for _, m in ipairs({ 'TxtTotToday', 'TxtTot7', 'TxtTot30' }) do setO(m, 'FontColor', totalCol) end
  local tp = parts(v.TodayParts, 4)
  setO('TxtTotToday', 'ToolTipText', string.format("Hoy: Claude %s / Codex %s / OpenCode %s / Tintero %s", fmt(tp[1]), fmt(tp[2]), fmt(tp[3]), fmt(tp[4])))
  local cost = tonumber(v.Cost30)
  if cost and cost > 0 then
    setT('TxtCost', string.format("~ %d $ en 30 dias", math.floor(cost + 0.5)))
    show('TxtCost', true)
    show('TxtCostSub', true)
  else
    show('TxtCost', false)
    show('TxtCostSub', false)
  end

  -- ===== tarjetas =====
  card('Claude', 'Claude', 'Claude', COL.claude, offline)
  card('Codex', 'Codex', 'Codex', COL.codex, offline)
  local openRows = card('GLM', 'Open', 'OpenCode', COL.glm, offline)

  -- OpenCode sin cuota (sin contrasena del servidor local): tokens de hoy y 7 dias
  local days = {}
  local grand, maxDay = 0, 1
  for i = 1, 30 do
    days[i] = parts(v['Day' .. string.format("%02d", i)], 4)
    local t = days[i][1] + days[i][2] + days[i][3] + days[i][4]
    grand = grand + t
    if t > maxDay then maxDay = t end
  end
  if openRows == 0 then
    local week = 0
    for i = 24, 30 do week = week + days[i][3] end
    setT('LblGLM1', 'Hoy'); setT('ValGLM1', fmt(days[30][3]))
    setT('LblGLM2', '7 dias'); setT('ValGLM2', fmt(week))
    for i = 1, 2 do show('LblGLM' .. i, true); show('ValGLM' .. i, true) end
  end

  -- banked de Codex
  local banked = tonumber(v.CodexBanked) or 0
  if banked > 0 then
    setT('ValCodex5', banked .. " disponible - resetea ya")
    local tipB = "Tienes " .. (banked == 1 and "1 reset bancarizado" or banked .. " resets bancarizados") ..
      ". Si lo aplicas, tu limite se reinicia ahora en lugar de esperar al reinicio programado."
    setO('LblCodex5', 'ToolTipText', tipB)
    setO('ValCodex5', 'ToolTipText', tipB)
  end
  show('LblCodex5', banked > 0)
  show('ValCodex5', banked > 0)

  -- ===== grafico =====
  for i = 1, 30 do dayBar(i, days[i], maxDay) end
  setT('TxtGraphTotal', fmt(grand) .. ' total')

  -- ===== equipos =====
  local count = math.min(MAX_DEVICES, tonumber(v.DevCount) or 0)
  for i = 1, MAX_DEVICES do
    local visible = i <= count
    for _, m in ipairs({ 'DevLine', 'DevDot', 'DevName', 'DevNote', 'DevStatus', 'DevLblT', 'DevT', 'DevLblW', 'DevW', 'DevLblM', 'DevM', 'DevBar' }) do
      show(m .. i, visible)
    end
    if visible then deviceRow(i, offline) end
  end
  local height = DEV_Y0 + math.max(1, count) * DEV_ROW + 10
  setO('MeterBG', 'Shape', string.format('Rectangle 0,0,812,%d,16 | Fill Color 17,17,27,235', height))

  -- centrar logo + nombre como conjunto
  for _, c in ipairs({ { "LogoClaude", "NameClaude", 144 }, { "LogoCodex", "NameCodex", 406 }, { "LogoOpenCode", "NameGLM", 668 } }) do
    SKIN:Bang('!UpdateMeter', c[2])
    local nm = SKIN:GetMeter(c[2])
    if nm then
      local w = nm:GetW()
      if w and w > 0 then
        local startX = math.floor(c[3] - (22 + 8 + w) / 2)
        SKIN:Bang('!MoveMeter', startX, 273, c[1])
        setO(c[2], 'X', math.floor(startX + 30))
      end
    end
  end

  SKIN:Bang('!UpdateMeter', '*')
  SKIN:Bang('!Redraw')
end
