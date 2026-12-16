param()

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
    Add-Content -Path $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' [durdur] ' + $msg) -Encoding UTF8
  } catch { }
}

$conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if (!$conns) {
  Log ("port $port dinlenmiyor; yapilacak islem yok")
  exit 0
}

foreach ($c in $conns) {
  $procId = $c.OwningProcess
  if ($procId -and $procId -ne $PID) {
    try {
      Stop-Process -Id $procId -Force -ErrorAction Stop
      Log ("durduruldu pid $procId")
    } catch {
      Log ("durdurma hatasi pid $procId : " + $_.Exception.Message)
    }
  }
}

Start-Sleep -Milliseconds 600
$left = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($left) {
  Log ("port $port hala dinleniyor (pid " + $left.OwningProcess + ")")
  exit 1
}
exit 0
