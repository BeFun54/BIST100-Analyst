param(
  [switch]$Quiet
)

$ErrorActionPreference = 'SilentlyContinue'
$root = $PSScriptRoot
$port = 3010
$logDir = Join-Path $root 'logs'
$log = Join-Path $logDir 'sunucu-plan.log'

try {
  $cfgPath = Join-Path $root 'sunucu-plan.json'
  if (Test-Path $cfgPath) {
    $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
    if ($cfg.serverPort) { $port = [int]$cfg.serverPort }
  }
} catch { }

function Log([string]$msg) {
  try {
    if (!(Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
    Add-Content -Path $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' [baslat] ' + $msg) -Encoding UTF8
  } catch { }
}

$listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listening) {
  if (!$Quiet) { Log ("port $port zaten dinleniyor (pid " + $listening.OwningProcess + ")") }
  exit 0
}

$node = 'C:\Program Files\nodejs\node.exe'
if (!(Test-Path -LiteralPath $node)) {
  $node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
}
if (!$node) {
  Log 'node.exe bulunamadi'
  exit 1
}

if (!(Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
$outLog = Join-Path $logDir 'server-auto.out.log'
$errLog = Join-Path $logDir 'server-auto.err.log'

try {
  Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog
  Log ("node baslatildi pid beklemede, port $port")
} catch {
  Log ('baslatma hatasi: ' + $_.Exception.Message)
  exit 1
}

for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  $listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listening) {
    Log ("sunucu ayakta (pid " + $listening.OwningProcess + ")")
    exit 0
  }
}

Log 'sunucu zaman asiminda ayaga kalkmadi'
exit 1
