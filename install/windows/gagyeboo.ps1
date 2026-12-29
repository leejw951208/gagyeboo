# 가계부 실행 도구(Windows). 가계부.bat이 부른다. 바꾸면 install/mac/가계부.command도 같이 고친다
# Windows PowerShell 5.1이 한글을 읽도록 UTF-8 BOM으로 저장한다
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location -LiteralPath $PSScriptRoot
$env:Path += ";$env:ProgramFiles\Docker\Docker\resources\bin"
# 폴더를 지우거나 새로 받아도 백업이 남도록 사용자 폴더에 둔다
$BackupDir = Join-Path $env:USERPROFILE '가계부 백업'

function Test-Docker {
  docker info 2>$null | Out-Null
  return $LASTEXITCODE -eq 0
}

function Confirm-Docker {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host 'Docker Desktop이 설치되어 있지 않아요.'
    Write-Host 'https://www.docker.com/products/docker-desktop 에서 설치한 뒤 다시 열어 주세요.'
    return $false
  }
  if (Test-Docker) { return $true }
  Write-Host 'Docker를 켜는 중이에요. 1~2분 걸릴 수 있어요.'
  $desktop = "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
  if (Test-Path -LiteralPath $desktop) { Start-Process -FilePath $desktop }
  for ($i = 0; $i -lt 90; $i++) {
    if (Test-Docker) { return $true }
    Start-Sleep -Seconds 2
  }
  Write-Host 'Docker가 켜지지 않았어요. Docker Desktop을 직접 연 뒤 다시 해 주세요.'
  return $false
}

function Get-AppPort {
  $line = docker compose port app 3000 2>$null | Select-Object -First 1
  if ($line) { return ($line -split ':')[-1].Trim() }
  return $null
}

function Show-Address {
  $port = Get-AppPort
  if (-not $port) {
    Write-Host '가계부가 꺼져 있어요. 1번으로 먼저 켜 주세요.'
    return
  }
  $route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
    Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
  $ip = $null
  if ($route) {
    $ip = (Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Select-Object -First 1).IPAddress
  }
  Write-Host ''
  Write-Host "  이 컴퓨터에서:  http://localhost:$port"
  if ($ip) {
    Write-Host "  휴대폰에서:     http://${ip}:$port  (같은 와이파이에서만 열려요)"
  } else {
    Write-Host '  휴대폰 주소를 찾지 못했어요. 와이파이 연결을 확인하세요.'
  }
}

function Start-App {
  Write-Host '가계부를 켜는 중이에요. 처음에는 몇 분 걸려요.'
  docker compose up -d | Out-Host
  if ($LASTEXITCODE -ne 0) {
    Write-Host "가계부를 켜지 못했어요. 인터넷 연결을 확인하고, 'port is already allocated'라고 나오면 8080 포트를 쓰는 다른 프로그램을 꺼 주세요."
    return
  }
  $port = Get-AppPort
  for ($i = 0; $i -lt 60; $i++) {
    try {
      Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://localhost:$port/api/health" | Out-Null
      Write-Host '가계부가 켜졌어요. 이 창은 닫아도 돼요.'
      Show-Address
      Start-Process "http://localhost:$port"
      return
    } catch {
      Start-Sleep -Seconds 2
    }
  }
  Write-Host '가계부가 응답하지 않아요. 잠시 뒤 다시 해 주세요.'
}

function Stop-App {
  docker compose stop | Out-Host
  if ($LASTEXITCODE -eq 0) { Write-Host '가계부를 껐어요. 기록은 그대로 있어요.' }
}

function Backup-App {
  docker compose up -d --wait db | Out-Host
  if ($LASTEXITCODE -ne 0) { return $false }
  New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
  $file = Join-Path $BackupDir ('가계부-' + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '.dump')
  docker compose exec -T db pg_dump -U gagyeboo -Fc -f /tmp/backup.dump gagyeboo | Out-Host
  if ($LASTEXITCODE -eq 0) {
    docker compose cp db:/tmp/backup.dump $file 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $file) -and (Get-Item -LiteralPath $file).Length -gt 0) {
      Write-Host "백업했어요: $file"
      return $true
    }
  }
  Write-Host '백업하지 못했어요.'
  return $false
}

function Update-App {
  Write-Host '먼저 지금 기록을 백업해요.'
  if (-not (Backup-App)) { return }
  docker compose pull | Out-Host
  if ($LASTEXITCODE -ne 0) {
    Write-Host '새 버전을 받지 못했어요. 인터넷 연결을 확인하세요. 기록은 그대로 있어요.'
    return
  }
  Start-App
}

# 백업 파일을 다른 DB(gagyeboo_restore)에 풀어 본다. 제대로 풀리면 $true
function Expand-Backup($file) {
  docker compose cp $file db:/tmp/restore.dump 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { return $false }
  docker compose exec -T db dropdb -U gagyeboo --if-exists --force gagyeboo_restore 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { return $false }
  docker compose exec -T db createdb -U gagyeboo gagyeboo_restore | Out-Host
  if ($LASTEXITCODE -ne 0) { return $false }
  docker compose exec -T db pg_restore -U gagyeboo --no-owner --exit-on-error -d gagyeboo_restore /tmp/restore.dump | Out-Host
  if ($LASTEXITCODE -ne 0) { return $false }
  docker compose exec -T db psql -U gagyeboo -d gagyeboo_restore -qAt -c 'select 1 from transactions limit 1' | Out-Null
  return $LASTEXITCODE -eq 0
}

function Restore-App {
  $files = @(Get-ChildItem -LiteralPath $BackupDir -Filter '*.dump' -ErrorAction SilentlyContinue | Sort-Object Name)
  if ($files.Count -eq 0) {
    Write-Host "백업 파일이 없어요. '$BackupDir' 폴더에 백업 파일을 넣어 주세요."
    return
  }
  Write-Host '되돌릴 백업을 고르세요.'
  for ($i = 0; $i -lt $files.Count; $i++) { Write-Host "  $($i + 1)) $($files[$i].Name)" }
  $n = Read-Host '번호'
  if ($n -notmatch '^[0-9]{1,4}$' -or [int]$n -lt 1 -or [int]$n -gt $files.Count) {
    Write-Host '취소했어요.'
    return
  }
  $file = $files[[int]$n - 1]
  Write-Host "지금 기록이 $($file.Name)의 기록으로 바뀌어요. 지금 기록은 먼저 백업해 둬요."
  if ((Read-Host '계속하려면 y를 입력하세요') -ne 'y') {
    Write-Host '취소했어요.'
    return
  }
  if (-not (Backup-App)) { return }
  # 다른 DB에 먼저 풀어 보고, 제대로 풀렸을 때만 지금 DB와 바꾼다
  if (-not (Expand-Backup $file.FullName)) {
    Write-Host '이 백업 파일을 읽지 못했어요. 지금 기록은 그대로 있어요.'
    return
  }
  docker compose stop app | Out-Host
  docker compose exec -T db dropdb -U gagyeboo --if-exists --force gagyeboo_old 2>$null | Out-Null
  docker compose exec -T db psql -U gagyeboo -d postgres -q -v ON_ERROR_STOP=1 --single-transaction -c 'alter database gagyeboo rename to gagyeboo_old' -c 'alter database gagyeboo_restore rename to gagyeboo' | Out-Host
  if ($LASTEXITCODE -eq 0) {
    docker compose exec -T db dropdb -U gagyeboo --force gagyeboo_old | Out-Host
    Write-Host '백업한 기록으로 되돌렸어요.'
  } else {
    Write-Host '되돌리지 못했어요. 지금 기록은 그대로 있어요.'
  }
  Start-App
}

Write-Host '가계부'
Write-Host ''
Write-Host '  1) 켜기'
Write-Host '  2) 끄기'
Write-Host '  3) 새 버전으로 바꾸기'
Write-Host '  4) 백업하기'
Write-Host '  5) 백업으로 되돌리기'
Write-Host '  6) 휴대폰 주소 보기'
Write-Host ''
$choice = Read-Host '번호를 입력하고 엔터를 누르세요 (그냥 엔터는 켜기)'
Write-Host ''
if ($choice -eq '') { $choice = '1' }
if ($choice -notmatch '^[1-6]$') {
  Write-Host '1부터 6 사이의 번호를 입력하세요.'
} elseif (Confirm-Docker) {
  switch ($choice) {
    '1' { Start-App }
    '2' { Stop-App }
    '3' { Update-App }
    '4' { if (Backup-App) { Invoke-Item -LiteralPath $BackupDir } }
    '5' { Restore-App }
    '6' { Show-Address }
  }
}
Write-Host ''
