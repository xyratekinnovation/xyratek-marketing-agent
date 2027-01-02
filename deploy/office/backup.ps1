# Nightly backup (the "Xyratek backup" task runs it at 23:30; run it by hand any time):
#   powershell -ExecutionPolicy Bypass -File deploy\office\backup.ps1
# Makes an encrypted copy of the whole database and of deploy\office\.env, keeps them in deploy\office\backups
# and copies them to BACKUP_DIR (a Google Drive folder). Old copies go after BACKUP_KEEP_DAYS; the newest 7 of
# each kind are always kept.
. "$PSScriptRoot\common.ps1"
Start-Log 'backup'
try {
  $script:Settings = Read-Settings
  if (-not $script:Settings['BACKUP_PASSPHRASE']) { throw 'BACKUP_PASSPHRASE is empty. Run setup.ps1.' }
  Wait-Docker -Minutes 15
  New-Item -ItemType Directory -Force -Path $LocalBackups | Out-Null
  $stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
  $names = @("xyratek-db-$stamp.xybk", "xyratek-settings-$stamp.xybk")

  Write-Host '==> Copying the database'
  Compose up -d --wait --wait-timeout 180 postgres
  Compose run --rm --no-deps dbtool pg_dump --format=custom --file=/work/latest.dump
  Write-Host '==> Encrypting'
  try {
    Compose run --rm --no-deps sealer seal /work/latest.dump "/backups/$($names[0])"
    Compose run --rm --no-deps sealer seal /settings/.env "/backups/$($names[1])"
  }
  finally {
    # The unencrypted copy never stays behind.
    Compose run --rm --no-deps dbtool rm -f /work/latest.dump
  }
  foreach ($n in $names) {
    $f = Get-Item -LiteralPath (Join-Path $LocalBackups $n)
    if ($f.Length -lt 100) { throw "$n is empty: the backup did not work." }
  }

  $dest = $script:Settings['BACKUP_DIR']
  if ($dest) {
    Write-Host '==> Copying to the backup folder'
    if (-not (Test-Path -LiteralPath $dest)) { New-Item -ItemType Directory -Force -Path $dest | Out-Null }
    foreach ($n in $names) {
      Copy-Item -LiteralPath (Join-Path $LocalBackups $n) -Destination (Join-Path $dest $n) -Force
      if ((Get-Item -LiteralPath (Join-Path $dest $n)).Length -ne (Get-Item -LiteralPath (Join-Path $LocalBackups $n)).Length) {
        throw "The copy of $n in the backup folder is incomplete."
      }
    }
  }
  else {
    Write-Host 'BACKUP_DIR is empty: the backup stays on this PC only.' -ForegroundColor Yellow
  }

  $keepDays = 30
  if ($script:Settings['BACKUP_KEEP_DAYS']) { $keepDays = [int]$script:Settings['BACKUP_KEEP_DAYS'] }
  $cutoff = (Get-Date).AddDays(-$keepDays)
  foreach ($folder in @($LocalBackups, $dest) | Where-Object { $_ }) {
    foreach ($kind in @('db', 'settings')) {
      Get-ChildItem -LiteralPath $folder -Filter "xyratek-$kind-*.xybk" |
        Sort-Object LastWriteTime -Descending | Select-Object -Skip 7 |
        Where-Object { $_.LastWriteTime -lt $cutoff } | Remove-Item -Force
    }
  }

  $size = [math]::Round((Get-Item -LiteralPath (Join-Path $LocalBackups $names[0])).Length / 1MB, 1)
  Write-Host "==> Backup done: $($names[0]) ($size MB)" -ForegroundColor Green
}
catch {
  Write-Host "BACKUP FAILED: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
finally { Stop-Transcript | Out-Null }
