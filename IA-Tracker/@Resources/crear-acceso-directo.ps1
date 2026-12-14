<#
.SYNOPSIS
  Crea un acceso directo del menu Inicio que muestra u oculta el widget
  IA-Tracker, con su icono y el atajo Ctrl+Alt+I.

.DESCRIPTION
  El acceso directo ejecuta Rainmeter.exe [!ToggleFade "IA-Tracker"]: si la
  skin esta visible la oculta y, si esta oculta, la muestra. Despues puedes
  anclarlo a la barra de tareas a mano (clic derecho > Anclar a la barra de
  tareas); Windows 11 no permite anclarlo desde un script.

  Rainmeter.exe se busca en el registro y, si no esta, en Program Files. Con
  una instalacion portable, indica la ruta con -RainmeterPath.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File crear-acceso-directo.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File crear-acceso-directo.ps1 -RainmeterPath "D:\Rainmeter\Rainmeter.exe" -Hotkey "CTRL+ALT+U"
#>
[CmdletBinding()]
param(
  # Ruta completa a Rainmeter.exe. Vacia: se detecta sola.
  [string]$RainmeterPath = '',
  # Nombre de la config en Rainmeter. Vacio: la carpeta de la skin.
  [string]$Config = '',
  # Atajo global de teclado.
  [string]$Hotkey = 'CTRL+ALT+I',
  # Crear el acceso directo sin atajo de teclado.
  [switch]$NoHotkey,
  # Nombre del acceso directo en el menu Inicio.
  [string]$Name = 'IA-Tracker'
)

$ErrorActionPreference = 'Stop'
if ($NoHotkey) { $Hotkey = '' }

function Find-Rainmeter {
  $keys = @(
    'HKLM:\SOFTWARE\WOW6432Node\Rainmeter',
    'HKLM:\SOFTWARE\Rainmeter',
    'HKCU:\SOFTWARE\Rainmeter'
  )
  foreach ($key in $keys) {
    try {
      $dir = (Get-ItemProperty -Path $key -ErrorAction Stop).'(default)'
      if ($dir) {
        $exe = Join-Path $dir 'Rainmeter.exe'
        if (Test-Path -LiteralPath $exe) { return $exe }
      }
    } catch {}
  }

  $dirs = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramW6432) |
    Where-Object { $_ } | Select-Object -Unique
  foreach ($dir in $dirs) {
    $exe = Join-Path $dir 'Rainmeter\Rainmeter.exe'
    if (Test-Path -LiteralPath $exe) { return $exe }
  }

  # Instalacion portable que ya esta en marcha.
  $proc = Get-Process -Name Rainmeter -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($proc -and $proc.Path) { return $proc.Path }

  return $null
}

if (-not $RainmeterPath) { $RainmeterPath = Find-Rainmeter }
if (-not $RainmeterPath -or -not (Test-Path -LiteralPath $RainmeterPath)) {
  throw 'No encuentro Rainmeter.exe. Indica su ruta con -RainmeterPath "...\Rainmeter.exe".'
}

$skinDir = Split-Path -Parent $PSScriptRoot
if (-not $Config) { $Config = Split-Path -Leaf $skinDir }

$icon = Join-Path $PSScriptRoot 'ia-tracker.ico'
if (-not (Test-Path -LiteralPath $icon)) { throw "Falta el icono: $icon" }

# Los atajos de teclado solo funcionan en accesos directos del menu Inicio o del escritorio.
$programs = [Environment]::GetFolderPath('Programs')
$lnkPath = Join-Path $programs "$Name.lnk"

$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath = $RainmeterPath
$lnk.Arguments = "[!ToggleFade `"$Config`"]"
$lnk.WorkingDirectory = Split-Path -Parent $RainmeterPath
$lnk.IconLocation = "$icon,0"
$lnk.Description = "Mostrar u ocultar el widget $Config"
$lnk.WindowStyle = 1
if ($Hotkey) { $lnk.Hotkey = $Hotkey }
$lnk.Save()

Write-Host "Acceso directo creado: $lnkPath"
Write-Host "  Destino: `"$RainmeterPath`" $($lnk.Arguments)"
if ($Hotkey) { Write-Host "  Atajo:   $Hotkey" }
Write-Host 'Para anclarlo: busca el acceso directo en el menu Inicio, clic derecho > Anclar a la barra de tareas.'
