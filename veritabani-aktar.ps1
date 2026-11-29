param([string]$Source)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dataDir = Join-Path $root 'data'
$destDb = Join-Path $dataDir 'bist100.db'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $dataDir ('yedek-' + $stamp)

Write-Host '=== BIST100 Analist - Veritabani Aktarma ===' -ForegroundColor Cyan
Write-Host ''
Write-Host 'ONEMLI: Aktarimdan once DIGER bilgisayarda sunucuyu KAPATIN.' -ForegroundColor Yellow
Write-Host 'Aksi halde veritabani kopyasi eksik veya bozuk olabilir.'
Write-Host ''

$src = if ([string]::IsNullOrWhiteSpace($Source)) {
  Read-Host 'Diger bilgisayardan kopyaladiginiz data klasorunun (veya proje klasorunun) tam yolu'
} else {
  $Source
}
if ([string]::IsNullOrWhiteSpace($src)) {
  throw 'Kaynak yol bos.'
}
$src = $src.Trim().Trim('"')

if (Test-Path -LiteralPath (Join-Path $src 'data\bist100.db')) {
  $src = Join-Path $src 'data'
}
$srcDb = Join-Path $src 'bist100.db'
if (-not (Test-Path -LiteralPath $srcDb)) {
  throw "Kaynakta bist100.db bulunamadi: $srcDb"
}

if (-not (Test-Path -LiteralPath $dataDir)) {
  New-Item -ItemType Directory -Path $dataDir | Out-Null
}

Write-Host ''
Write-Host '1) Yerel sunucu durduruluyor...' -ForegroundColor Yellow
$conn = Get-NetTCPConnection -LocalPort 3010 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($conn) {
  try {
    Stop-Process -Id $conn.OwningProcess -Force
    Start-Sleep -Seconds 1
    Write-Host '   Sunucu durduruldu.'
  } catch {
    Write-Host ('   UYARI: Sunucu durdurulamadi: ' + $_.Exception.Message) -ForegroundColor Red
  }
} else {
  Write-Host '   Sunucu zaten kapali.'
}

Write-Host '2) Mevcut veriler yedekleniyor...' -ForegroundColor Yellow
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
foreach ($name in @('bist100.db', 'bist100.db-wal', 'bist100.db-shm', '.secret')) {
  $p = Join-Path $dataDir $name
  if (Test-Path -LiteralPath $p) {
    Copy-Item -LiteralPath $p -Destination (Join-Path $backupDir $name) -Force
  }
}
Write-Host ('   Yedek: ' + $backupDir)

Write-Host '3) Kaynak veritabani kopyalaniyor...' -ForegroundColor Yellow
foreach ($name in @('bist100.db', 'bist100.db-wal', 'bist100.db-shm')) {
  $p = Join-Path $dataDir $name
  if (Test-Path -LiteralPath $p) {
    Remove-Item -LiteralPath $p -Force
  }
}
Copy-Item -LiteralPath $srcDb -Destination $destDb -Force
foreach ($name in @('bist100.db-wal', 'bist100.db-shm')) {
  $sp = Join-Path $src $name
  if (Test-Path -LiteralPath $sp) {
    Copy-Item -LiteralPath $sp -Destination (Join-Path $dataDir $name) -Force
  }
}

$srcSecret = Join-Path $src '.secret'
if (Test-Path -LiteralPath $srcSecret) {
  Copy-Item -LiteralPath $srcSecret -Destination (Join-Path $dataDir '.secret') -Force
  Write-Host '   .secret kopyalandi (AI anahtari sifrelemesi).'
} else {
  Write-Host '   UYARI: Kaynakta .secret yok. Hesap calisir ama kayitli AI anahtari cozulemeyebilir.' -ForegroundColor Yellow
}

Write-Host '4) Veritabani dogrulaniyor...' -ForegroundColor Yellow
$node = Get-Command node -ErrorAction SilentlyContinue
$userCount = $null
if ($node) {
  try {
    $userCount = & $node.Source -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1],{readOnly:true});console.log(db.prepare('SELECT COUNT(*) c FROM users').get().c);" $destDb 2>$null
    if ($LASTEXITCODE -eq 0) {
      Write-Host ('   Kullanici sayisi: ' + $userCount) -ForegroundColor Green
    } else {
      Write-Host '   UYARI: Veritabani okunamadi. Dosyalari kontrol edin.' -ForegroundColor Red
    }
  } catch {
    Write-Host '   UYARI: Veritabani dogrulanamadi.' -ForegroundColor Red
  }
} else {
  Write-Host '   Node.js bulunamadi; dogrulama atlandi.' -ForegroundColor Yellow
}

if ($userCount -ne $null -and [int]$userCount -le 0) {
  Write-Host '   UYARI: Kaynakta kullanici yok. Yanlis data klasoru secmis olabilirsiniz.' -ForegroundColor Yellow
}

Write-Host ''
Write-Host '5) Sunucu baslatiliyor...' -ForegroundColor Yellow
$started = $false
if ($node) {
  Start-Process -FilePath $node.Source -ArgumentList 'server.js' -WorkingDirectory $root
  $started = $true
  Start-Sleep -Seconds 2
} else {
  $bat = Join-Path $root 'BIST100 Baslat.bat'
  if (Test-Path -LiteralPath $bat) {
    Start-Process -FilePath $bat -WorkingDirectory $root
    $started = $true
    Start-Sleep -Seconds 2
  }
}

$ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object -First 1 -ExpandProperty IPAddress)

Write-Host ''
if ($started) {
  Write-Host 'TAMAM. Bu bilgisayar artik sunucu.' -ForegroundColor Green
  Write-Host 'Bu bilgisayarda: http://localhost:3010'
  if ($ip) {
    Write-Host ('Diger bilgisayarda: http://' + $ip + ':3010')
  }
} else {
  Write-Host 'Kopyalama tamam ama sunucu otomatik baslatilamadi.' -ForegroundColor Yellow
  Write-Host 'BIST100 Baslat.bat dosyasini calistirin.'
}

Write-Host ''
Write-Host 'NOT: Diger bilgisayarda localhost:3010 acmayin; yukaridaki IP adresini kullanin.' -ForegroundColor Cyan
Write-Host ('Geri almak icin yedek: ' + $backupDir)
