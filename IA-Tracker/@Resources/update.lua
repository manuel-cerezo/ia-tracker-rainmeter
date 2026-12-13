-- IA-Tracker v2 · cuotas (anillos % USADO) + resets + banked + grafico 30 dias
local v = {}
local dayTips = {}

-- paleta (ASCII para evitar mojibake)
local COL = {
  claude = "250,179,135",
  openai = "165,173,200",
  glm = "148,226,213",
}

local function fmt(n)
  n = tonumber(n) or 0
  if n >= 1e9 then
    local s = string.format("%.1f", n / 1e9):gsub("(%.%d)0$", "%1"):gsub("%.0$", "")
    return (s:gsub("%.", ",")) .. " B"
  end
  if n >= 1e6 then return string.format("%d", math.floor(n / 1e6 + 0.5)) .. " M" end
  if n >= 1e3 then return string.format("%d", math.floor(n / 1e3 + 0.5)) .. " k" end
  return tostring(n)
end

-- fecha corta en espanol: "vie 12 dic"
local DIAS = { "dom", "lun", "mar", "mie", "jue", "vie", "sab" }
local MESES = { "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic" }
local function fechaES(epoch)
  local t = os.date("*t", epoch)
  return DIAS[t.wday] .. " " .. t.day .. " " .. MESES[t.month]
end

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

-- % (fraccion restante directamente)
local function usedPct(left)
  local n = tonumber(left)
  if n == nil then return "-" end
  return string.format("%d%%", math.floor(n * 100 + 0.5))
end

-- anillo: valor = fraccion restante; a 0 se oculta (nada libre que mostrar)
local function ringFrac(name, frac)
  frac = tonumber(frac) or 0
  SKIN:Bang('!SetOption', 'Calc' .. name .. 'Ring', 'Formula', string.format("%.4f", frac))
  SKIN:Bang('!UpdateMeasure', 'Calc' .. name .. 'Ring')
  if frac > 0.001 then SKIN:Bang('!ShowMeter', 'Ring' .. name) else SKIN:Bang('!HideMeter', 'Ring' .. name) end
end

local function setT(meter, txt) SKIN:Bang('!SetOption', meter, 'Text', txt) end

-- barra apilada de un dia (claude, openai/codex, opencode) dentro de 90px
local GRAPH_H = 90
local GRAPH_MAX = 1
local function dayBar(idx, ca, op, gl)
  local meter = 'Day' .. string.format("%02d", idx)
  local total = ca + op + gl
  local fechaEpoch = os.time() - (30 - idx) * 86400
  local fecha = (idx == 30 and "hoy") or (idx == 29 and "ayer") or fechaES(fechaEpoch)
  if total <= 0 then
    dayTips[idx] = fecha .. ": sin uso"
  else
    dayTips[idx] = string.format("%s - Anthropic %s / OpenAI %s / OpenCode %s (total %s)", fecha, fmt(ca), fmt(op), fmt(gl), fmt(total))
  end
  if total <= 0 then
    SKIN:Bang('!SetOption', meter, 'Shape', 'Rectangle 0,0,1,1 | Fill Color 0,0,0,0')
    SKIN:Bang('!SetOption', meter, 'Shape2', 'Rectangle 0,0,1,1 | Fill Color 0,0,0,0')
    SKIN:Bang('!SetOption', meter, 'Shape3', 'Rectangle 0,0,1,1 | Fill Color 0,0,0,0')
    return
  end
  local sc = GRAPH_H / GRAPH_MAX
  local hC = math.max(1, math.floor(ca * sc + 0.5))
  local hO = math.max(1, math.floor(op * sc + 0.5))
  local hG = math.max(1, math.floor(gl * sc + 0.5))
  local y0 = GRAPH_H - hC
  SKIN:Bang('!SetOption', meter, 'Shape', string.format('Rectangle 0,%d,18,%d | Fill Color %s,255', y0, hC, COL.claude))
  SKIN:Bang('!SetOption', meter, 'Shape2', string.format('Rectangle 0,%d,18,%d | Fill Color %s,255', y0 - hO, hO, COL.openai))
  SKIN:Bang('!SetOption', meter, 'Shape3', string.format('Rectangle 0,%d,%d,%d | Fill Color %s,255', y0 - hO - hG, 18, hG, COL.glm))
end

-- hover de las barras del grafico
function day(args)
  local idx = tonumber(args)
  local tip = (idx and dayTips[idx]) or ""
  if tip == "" then
    setT('TxtDayInfo', 'Pasa el raton por una barra para ver el detalle del dia')
  else
    setT('TxtDayInfo', tip)
  end
  SKIN:Bang('!UpdateMeter', 'TxtDayInfo')
  SKIN:Bang('!Redraw')
end

-- ritmo: compara gasto vs tiempo transcurrido de la ventana que ata a cada uno
local function pace()
  local worst = 0
  for _, p in ipairs({ { left1 = v.ClaudeWeekLeft, reset1 = v.ClaudeWeekReset, sec = 604800, left2 = v.Claude5hLeft, reset2 = v.Claude5hReset, sec2 = 18000 },
                       { left1 = v.OpenWeekLeft, reset1 = v.OpenWeekReset, sec = 604800, left2 = v.OpenRollLeft, reset2 = v.OpenRollReset, sec2 = 18000 } }) do
    for _, w in ipairs({ { left = p.left1, reset = p.reset1, sec = p.sec }, { left = p.left2, reset = p.reset2, sec = p.sec2 } }) do
      local l, r, s = tonumber(w.left), tonumber(w.reset), tonumber(w.sec)
      if l and r and s and r > os.time() then
        local elapsed = 1 - (r - os.time()) / s
        local over = (1 - l) - elapsed
        if over > worst then worst = over end
      end
    end
  end
  return worst
end

local lastContent = nil
local lastPaint = 0

function Update()
  local path = SELF:GetOption("VarsPath")
  local f = io.open(path, "r"); if not f then return end
  local content = f:read("*a")
  f:close()
  -- pinta solo si cambiaron los datos, o cada 60s para refrescar las cuentas atras
  if content == lastContent and (os.time() - lastPaint) < 60 then return end
  lastContent = content
  lastPaint = os.time()
  v = {}
  for line in content:gmatch("[^\r\n]+") do
    local k, val = line:match("^([%w_]+)=(.*)$")
    if k then v[k] = val end
  end

  -- ===== CLAUDE (anillo = usado de la ventana que ata) =====
  local cw, c5 = tonumber(v.ClaudeWeekLeft), tonumber(v.Claude5hLeft)
  local cBind
  if cw == nil and c5 == nil then cBind = nil else cBind = math.min(cw or 1, c5 or 1) end
  ringFrac('Claude', cBind)
  setT('RingTxtClaude', cBind and usedPct(cBind) or "-")
  setT('ValClaude1', usedPct(v.ClaudeWeekLeft) .. "  -  " .. cd(v.ClaudeWeekReset))
  setT('ValClaude2', usedPct(v.Claude5hLeft) .. "  -  " .. cd(v.Claude5hReset))
  local cwR, c5R = tonumber(v.ClaudeWeekReset), tonumber(v.Claude5hReset)
  local tipCw = cwR and cwR > 0 and ("Resetea: " .. fechaES(cwR) .. " " .. os.date("%H:%M", cwR)) or "Sin reset pendiente"
  local tipC5 = c5R and c5R > 0 and ("Resetea: " .. fechaES(c5R) .. " " .. os.date("%H:%M", c5R)) or "Sin reset pendiente"
  SKIN:Bang('!SetOption', 'ValClaude1', 'ToolTipText', tipCw)
  SKIN:Bang('!SetOption', 'LblClaude1', 'ToolTipText', tipCw)
  SKIN:Bang('!SetOption', 'ValClaude2', 'ToolTipText', tipC5)
  SKIN:Bang('!SetOption', 'LblClaude2', 'ToolTipText', tipC5)

  -- ===== CODEX =====
  local dw, d5 = tonumber(v.CodexWeekLeft), tonumber(v.Codex5hLeft)
  local dBind
  if dw == nil and d5 == nil then dBind = nil else dBind = math.min(dw or 1, d5 or 1) end
  ringFrac('Codex', dBind)
  setT('RingTxtCodex', dBind and usedPct(dBind) or "-")
  setT('ValCodex1', usedPct(v.CodexWeekLeft) .. "  -  " .. cd(v.CodexWeekReset))
  setT('ValCodex2', usedPct(v.Codex5hLeft) .. "  -  " .. cd(v.Codex5hReset))
  local dwR, d5R = tonumber(v.CodexWeekReset), tonumber(v.Codex5hReset)
  local tipDw = dwR and dwR > 0 and ("Resetea: " .. fechaES(dwR) .. " " .. os.date("%H:%M", dwR)) or "Sin reset pendiente"
  local tipD5 = d5R and d5R > 0 and ("Resetea: " .. fechaES(d5R) .. " " .. os.date("%H:%M", d5R)) or "Sin reset pendiente"
  SKIN:Bang('!SetOption', 'ValCodex1', 'ToolTipText', tipDw)
  SKIN:Bang('!SetOption', 'LblCodex1', 'ToolTipText', tipDw)
  SKIN:Bang('!SetOption', 'ValCodex2', 'ToolTipText', tipD5)
  SKIN:Bang('!SetOption', 'LblCodex2', 'ToolTipText', tipD5)

  -- ===== OPENCODE GO (tres ventanas reales) =====
  local ow, orl, om = tonumber(v.OpenWeekLeft), tonumber(v.OpenRollLeft), tonumber(v.OpenMonthLeft)
  if ow == nil and orl == nil and om == nil then
    ringFrac('GLM', 0)
    setT('RingTxtGLM', "-")
    setT('ValGLM1', fmt(v.GLMToday))
    setT('ValGLM2', fmt(v.GLMWeek))
    setT('LblGLM1', 'Hoy')
    setT('LblGLM2', '7 dias')
    setT('LblGLM3', 'Cuota')
  else
    local oBind = math.min(ow or 1, orl or 1, om or 1)
    ringFrac('GLM', oBind)
    setT('RingTxtGLM', usedPct(oBind))
    setT('LblGLM1', 'Semana')
    setT('LblGLM2', '5 h')
    setT('LblGLM3', 'Mes')
    setT('ValGLM1', usedPct(v.OpenWeekLeft) .. "  -  " .. cd(v.OpenWeekReset))
    setT('ValGLM2', usedPct(v.OpenRollLeft) .. "  -  " .. cd(v.OpenRollReset))
    setT('ValGLM3', usedPct(v.OpenMonthLeft) .. "  -  " .. cd(v.OpenMonthReset))
  end

  -- ===== CODEX BANKED (fila propia: disponibilidad y fecha que daria) =====
  local banked = tonumber(v.CodexBanked) or 0
  if banked > 0 then
    setT('LblCodex5', 'Banked')
    setT('ValCodex5', banked .. " disponible - resetea ya")
    local tipB = "Tienes " .. (banked == 1 and "1 reset bancarizado" or banked .. " resets bancarizados") ..
      ". Si lo aplicas, tu limite se reinicia ahora mismo en lugar de esperar el reset programado."
    SKIN:Bang('!SetOption', 'LblCodex5', 'ToolTipText', tipB)
    SKIN:Bang('!SetOption', 'ValCodex5', 'ToolTipText', tipB)
    SKIN:Bang('!ShowMeter', 'LblCodex5')
    SKIN:Bang('!ShowMeter', 'ValCodex5')
  else
    SKIN:Bang('!HideMeter', 'LblCodex5')
    SKIN:Bang('!HideMeter', 'ValCodex5')
  end

  -- ===== grafico 30 dias =====
  local grand, maxDay = 0, 1
  local days = {}
  for i = 1, 30 do
    local s = v['Day' .. string.format("%02d", i)]
    local ca, op, gl = 0, 0, 0
    if s then
      local a, b, c = s:match("^(%d+),(%d+),(%d+)$")
      if a then ca, op, gl = tonumber(a), tonumber(b), tonumber(c) end
    end
    days[i] = { ca, op, gl }
    grand = grand + ca + op + gl
    if ca + op + gl > maxDay then maxDay = ca + op + gl end
  end
  GRAPH_MAX = maxDay
  for i = 1, 30 do
    dayBar(i, days[i][1], days[i][2], days[i][3])
  end
  setT('TxtGraphTotal', fmt(grand) .. ' total')

  -- ===== franja HOY =====
  local tC, tO, tG = tonumber(v.TodayClaude) or 0, tonumber(v.TodayCodex) or 0, tonumber(v.GLMToday) or 0
  local tTot = tC + tO + tG
  setT('TxtToday', fmt(tTot))
  local barW = 280
  local wC, wO, wG = 0, 0, 0
  if tTot > 0 then
    wC = math.max(2, math.floor(tC / tTot * barW + 0.5))
    wO = math.max(2, math.floor(tO / tTot * barW + 0.5))
    wG = math.max(2, math.floor(tG / tTot * barW + 0.5))
  end
  SKIN:Bang('!SetOption', 'BarHoy', 'Shape', string.format('Rectangle 0,0,%d,10,5 | Fill Color %s,255', wC, COL.claude))
  SKIN:Bang('!SetOption', 'BarHoy', 'Shape2', string.format('Rectangle %d,0,%d,10,5 | Fill Color %s,255', wC, wO, COL.openai))
  SKIN:Bang('!SetOption', 'BarHoy', 'Shape3', string.format('Rectangle %d,0,%d,10,5 | Fill Color %s,255', wC + wO, wG, COL.glm))
  setT('TxtHoyLegend', string.format('Anthropic %s  -  OpenAI %s  -  OpenCode %s', fmt(tC), fmt(tO), fmt(tG)))

  -- indicador de ritmo
  local worst = pace()
  if worst > 0.05 then
    setT('TxtPace', '|  RITMO ALTO')
    SKIN:Bang('!SetOption', 'TxtPace', 'FontColor', '250,179,135,255')
  else
    setT('TxtPace', '|  RITMO OK')
    SKIN:Bang('!SetOption', 'TxtPace', 'FontColor', '148,226,213,255')
  end

  setT('TxtUpd', v.Updated or '')

  -- centrar logo + nombre como conjunto
  for _, c in ipairs({ { "LogoClaude", "NameClaude", 144 }, { "LogoCodex", "NameCodex", 406 }, { "LogoOpenCode", "NameGLM", 668 } }) do
    local nm = SKIN:GetMeter(c[2])
    if nm then
      local w = nm:GetW()
      if w and w > 0 then
        local startX = math.floor(c[3] - (22 + 8 + w) / 2)
        SKIN:Bang('!MoveMeter', startX, 199, c[1])
        SKIN:Bang('!SetOption', c[2], 'X', math.floor(startX + 30))
        SKIN:Bang('!UpdateMeter', c[2])
      end
    end
  end

  SKIN:Bang('!UpdateMeter', '*')
  SKIN:Bang('!Redraw')
end
