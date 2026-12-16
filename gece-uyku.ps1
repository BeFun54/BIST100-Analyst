param(
  [switch]$DryRun,
  [int]$MaxSeconds = 0,
  [int]$IdleSecondsOverride = 0
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$cfgPath = Join-Path $root 'sunucu-plan.json'
$logDir = Join-Path $root 'logs'
$log = Join-Path $logDir 'gece-uyku.log'

function Log([string]$msg) {
  try {
    if (!(Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
    Add-Content -Path $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' [gece] ' + $msg) -Encoding UTF8
  } catch { }
}

function Parse-HHMM([string]$s) {
  $ts = [TimeSpan]::Zero
  $ok = [TimeSpan]::TryParseExact(
    $s,
    'hh\:mm',
    [Globalization.CultureInfo]::InvariantCulture,
    [Globalization.TimeSpanStyles]::None,
    [ref]$ts
  )
  if (!$ok) { throw "Gecersiz saat (HH:mm): $s" }
  return $ts
}

if (!(Test-Path $cfgPath)) {
  Log 'sunucu-plan.json bulunamadi'
  exit 1
}

$cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
if ($cfg.nightSleep -eq $false) {
  Log 'nightSleep kapali; cikiliyor'
  exit 0
}

$nightStart = Parse-HHMM ([string]$cfg.nightStart)
$nightEnd = Parse-HHMM ([string]$cfg.nightEnd)
$serverStart = Parse-HHMM ([string]$cfg.serverStart)
$serverStop = Parse-HHMM ([string]$cfg.serverStop)
$idleMinutes = [int]$cfg.idleMinutes
if ($idleMinutes -lt 1) { $idleMinutes = 30 }
if ($IdleSecondsOverride -gt 0) {
  $idleMs = $IdleSecondsOverride * 1000
} else {
  $idleMs = $idleMinutes * 60 * 1000
}

$dayMap = @{
  'Sun' = 'Sunday'; 'Mon' = 'Monday'; 'Tue' = 'Tuesday'; 'Wed' = 'Wednesday';
  'Thu' = 'Thursday'; 'Fri' = 'Friday'; 'Sat' = 'Saturday';
  'Sunday' = 'Sunday'; 'Monday' = 'Monday'; 'Tuesday' = 'Tuesday'; 'Wednesday' = 'Wednesday';
  'Thursday' = 'Thursday'; 'Friday' = 'Friday'; 'Saturday' = 'Saturday'
}
$serverDays = @()
foreach ($d in @($cfg.serverDays)) {
  $key = [string]$d
  if ($dayMap.ContainsKey($key)) { $serverDays += $dayMap[$key] }
}

function Test-Between([TimeSpan]$t, [TimeSpan]$s, [TimeSpan]$e) {
  if ($s -lt $e) { return ($t -ge $s -and $t -lt $e) }
  if ($s -gt $e) { return ($t -ge $s -or $t -lt $e) }
  return $false
}

function Test-Night([datetime]$now) {
  return (Test-Between $now.TimeOfDay $nightStart $nightEnd)
}

function Test-ServerActive([datetime]$now) {
  if ($serverDays -notcontains $now.DayOfWeek.ToString()) { return $false }
  return (Test-Between $now.TimeOfDay $serverStart $serverStop)
}

if (-not ('BistIdle' -as [type])) {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class BistIdle {
  [StructLayout(LayoutKind.Sequential)]
  struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")]
  static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
  [DllImport("kernel32.dll")]
  static extern uint GetTickCount();
  public static uint IdleMs() {
    LASTINPUTINFO l = new LASTINPUTINFO();
    l.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    if (!GetLastInputInfo(ref l)) return 0;
    return unchecked(GetTickCount() - l.dwTime);
  }
}
"@
}

$started = Get-Date
Log ("watcher basladi; gece $($cfg.nightStart)-$($cfg.nightEnd), idle $idleMinutes dk, dryRun=$DryRun")

while ($true) {
  $now = Get-Date
  if (-not (Test-Night $now)) {
    Log 'gece penceresi bitti; cikiliyor'
    break
  }
  if (Test-ServerActive $now) {
    Log 'sunucu aktif saatleri basladi; gece uykusu iptal'
    break
  }
  if ($MaxSeconds -gt 0 -and ((Get-Date) - $started).TotalSeconds -ge $MaxSeconds) {
    Log "MaxSeconds=$MaxSeconds doldu; cikiliyor"
    break
  }

  $idle = [BistIdle]::IdleMs()
  if ($idle -ge $idleMs) {
    if ($DryRun) {
      Log ("DRY-RUN: uyku tetiklenirdi (idle " + [math]::Round($idle / 1000 / 60, 1) + " dk)")
      break
    }
    Log ("uykuya geciliyor (idle " + [math]::Round($idle / 1000 / 60, 1) + " dk)")
    try {
      Start-Process -FilePath 'rundll32.exe' -ArgumentList 'powrprof.dll,SetSuspendState 0,1,0' -WindowStyle Hidden -Wait
      Log 'uykudan donuldu'
    } catch {
      Log ('uyku hatasi: ' + $_.Exception.Message)
    }
    Start-Sleep -Seconds 5
  } else {
    Start-Sleep -Seconds 10
  }
}
