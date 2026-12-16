param(
  [switch]$Remove,
  [switch]$Status
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$configPath = Join-Path $root 'sunucu-plan.json'
$psExe = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'

$taskStart = 'BIST100-Sunucu-Baslat'
$taskStop = 'BIST100-Sunucu-Durdur'
$taskSleep = 'BIST100-Gece-Uyku'

if ($Remove) {
  foreach ($n in @($taskStart, $taskStop, $taskSleep)) {
    Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue
  }
  Write-Output 'Gorevler kaldirildi.'
  exit 0
}

if ($Status) {
  Get-ScheduledTask -TaskName @($taskStart, $taskStop, $taskSleep) -ErrorAction SilentlyContinue | ForEach-Object {
    $info = Get-ScheduledTaskInfo -TaskName $_.TaskName -ErrorAction SilentlyContinue
    [pscustomobject]@{
      Gorev = $_.TaskName
      Durum = $_.State
      Sonraki = $info.NextRunTime
      Son = $info.LastRunTime
      Sonuc = $info.LastTaskResult
      Uyandir = $_.Settings.WakeToRun
    }
  } | Format-Table -AutoSize
  exit 0
}

if (!(Test-Path $configPath)) { throw 'sunucu-plan.json bulunamadi' }
$cfg = Get-Content $configPath -Raw | ConvertFrom-Json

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

$serverStart = Parse-HHMM ([string]$cfg.serverStart)
$serverStop = Parse-HHMM ([string]$cfg.serverStop)
$nightStart = Parse-HHMM ([string]$cfg.nightStart)
$nightEnd = Parse-HHMM ([string]$cfg.nightEnd)
$idleMinutes = [int]$cfg.idleMinutes
$port = [int]$cfg.serverPort
if ($port -lt 1 -or $port -gt 65535) { throw 'serverPort gecersiz' }
if ($idleMinutes -lt 1 -or $idleMinutes -gt 240) { throw 'idleMinutes 1-240 arasinda olmali' }

$dayMap = @{
  'Sun' = 'Sunday'; 'Mon' = 'Monday'; 'Tue' = 'Tuesday'; 'Wed' = 'Wednesday';
  'Thu' = 'Thursday'; 'Fri' = 'Friday'; 'Sat' = 'Saturday';
  'Sunday' = 'Sunday'; 'Monday' = 'Monday'; 'Tuesday' = 'Tuesday'; 'Wednesday' = 'Wednesday';
  'Thursday' = 'Thursday'; 'Friday' = 'Friday'; 'Saturday' = 'Saturday'
}
$days = @()
foreach ($d in @($cfg.serverDays)) {
  $key = [string]$d
  if ($dayMap.ContainsKey($key)) { $days += $dayMap[$key] }
  else { throw "Gecersiz gun: $key" }
}
$days = @($days | Select-Object -Unique)
if ($days.Count -eq 0) { throw 'serverDays bos olamaz' }

$me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited

$startAt = [datetime]::Today.Add($serverStart)
$stopAt = [datetime]::Today.Add($serverStop)
$nightAt = [datetime]::Today.Add($nightStart)

$triggerStart = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $days -At $startAt
$triggerStop = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $days -At $stopAt
$triggerSleep = New-ScheduledTaskTrigger -Daily -At $nightAt

$actionStart = New-ScheduledTaskAction -Execute $psExe -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $root 'sunucu-baslat.ps1') + '"') -WorkingDirectory $root
$actionStop = New-ScheduledTaskAction -Execute $psExe -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $root 'sunucu-durdur.ps1') + '"') -WorkingDirectory $root
$actionSleep = New-ScheduledTaskAction -Execute $psExe -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $root 'gece-uyku.ps1') + '"') -WorkingDirectory $root

$settingsStart = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
$settingsStop = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew
$settingsSleep = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 12) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $taskStart -Action $actionStart -Trigger $triggerStart -Settings $settingsStart -Principal $principal -Description "BIST100 sunucusunu baslatir; bilgisayari uyandirir (port $port)." -Force | Out-Null
Register-ScheduledTask -TaskName $taskStop -Action $actionStop -Trigger $triggerStop -Settings $settingsStop -Principal $principal -Description "BIST100 sunucusunu durdurur (port $port)." -Force | Out-Null

if ($cfg.nightSleep -eq $false) {
  Unregister-ScheduledTask -TaskName $taskSleep -Confirm:$false -ErrorAction SilentlyContinue
} else {
  Register-ScheduledTask -TaskName $taskSleep -Action $actionSleep -Trigger $triggerSleep -Settings $settingsSleep -Principal $principal -Description "Gece $($cfg.nightStart)-$($cfg.nightEnd) arasi $idleMinutes dk hareketsizlikte bilgisayari uyutur." -Force | Out-Null
}

try {
  & powercfg.exe /setacvalueindex SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 | Out-Null
  $acExit = $LASTEXITCODE
  & powercfg.exe /setdcvalueindex SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 | Out-Null
  $dcExit = $LASTEXITCODE
  & powercfg.exe /setactive SCHEME_CURRENT | Out-Null
  Write-Output "RTC wake: AC=$acExit DC=$dcExit (0=ayarlandi)"
} catch {
  Write-Output ('Uyari: RTC wake ayarlanamadi: ' + $_.Exception.Message)
}

Write-Output ''
Write-Output 'Kurulum tamamlandi.'
Write-Output ("Sunucu: " + (($days -join ', ')) + " | " + $cfg.serverStart + " - " + $cfg.serverStop)
if ($cfg.nightSleep -ne $false) {
  Write-Output ("Gece uykusu: her gun " + $cfg.nightStart + " - " + $cfg.nightEnd + " | " + $idleMinutes + " dk hareketsizlik")
}

Get-ScheduledTask -TaskName @($taskStart, $taskStop, $taskSleep) -ErrorAction SilentlyContinue | ForEach-Object {
  $info = Get-ScheduledTaskInfo -TaskName $_.TaskName -ErrorAction SilentlyContinue
  [pscustomobject]@{
    Gorev = $_.TaskName
    Durum = $_.State
    Sonraki = $info.NextRunTime
    Uyandir = $_.Settings.WakeToRun
  }
} | Format-Table -AutoSize
