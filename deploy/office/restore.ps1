# Brings back a backup (docs/office-pc.md, "Restoring"). Replaces ALL data in the system with the backup's.
#   powershell -ExecutionPolicy Bypass -File deploy\office\restore.ps1 -File "G:\My Drive\Xyratek backups\xyratek-db-2027-01-05_2330.xybk"
# A settings backup (xyratek-settings-*.xybk) is opened to deploy\office\.env.restored instead, for you to check
# and rename to .env: that works on a new PC with only the passphrase.
param([Parameter(Mandatory = $true)][string]$File)
. "$PSScriptRoot\common.ps1"
if (-not (Test-Path -LiteralPath $File)) { throw "No such file: $File" }
$item = Get-Item -LiteralPath $File

function Get-Passphrase {
  if (Test-Path -LiteralPath $EnvFile) {
    $p = (Read-Settings)['BACKUP_PASSPHRASE']
    if ($p) { return $p }
  }
  $secure = Read-Host 'Backup passphrase' -AsSecureString
  return [System.Net.NetworkCredential]::new('', $secure).Password
}

Wait-Docker -Minutes 10
New-Item -ItemType Directory -Force -Path $LocalBackups | Out-Null

if ($item.Name -like 'xyratek-settings-*') {
  # Plain Docker, so this works before anything else is set up.
  $work = Join-Path $LocalBackups 'restore-settings.xybk'
  Copy-Item -LiteralPath $item.FullName -Destination $work -Force
  $env:BACKUP_PASSPHRASE = Get-Passphrase
  try {
    $code = Run docker run --rm -e BACKUP_PASSPHRASE -v "${Office}:/office" node:22-bookworm-slim `
      node /office/backup-crypt.mjs open /office/backups/restore-settings.xybk /office/.env.restored
    if ($code -ne 0) { throw 'Could not open the settings backup (wrong passphrase, or a damaged file).' }
  }
  finally {
    Remove-Item Env:\BACKUP_PASSPHRASE -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $work -Force -ErrorAction SilentlyContinue
  }
  Write-Host 'Opened to deploy\office\.env.restored. Check it, then rename it to .env (replacing any other) and run update.ps1.' -ForegroundColor Green
  exit 0
}

if ($item.Name -notlike 'xyratek-db-*') { throw 'That is not a Xyratek backup (xyratek-db-... or xyratek-settings-...).' }
$script:Settings = Read-Settings
Write-Host ''
Write-Host "This replaces ALL data in the system with the backup from $($item.LastWriteTime)." -ForegroundColor Yellow
Write-Host 'Everything since then (leads, emails, replies, reviews) will be lost. A backup of today is made first.'
if ((Read-Host 'Type RESTORE to continue') -ne 'RESTORE') { Write-Host 'Nothing changed.'; exit 0 }

Start-Log 'restore'
try {
  Write-Host '==> Backing up the data as it is now'
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Office 'backup.ps1')
  if ($LASTEXITCODE -ne 0) { throw 'The safety backup failed, so nothing was restored.' }

  $inside = 'restore-in.xybk'
  Copy-Item -LiteralPath $item.FullName -Destination (Join-Path $LocalBackups $inside) -Force
  Write-Host '==> Opening the backup'
  Compose run --rm --no-deps sealer open "/backups/$inside" /work/restore.dump

  Write-Host '==> Stopping the apps'
  Compose stop web workers api
  if ($script:Settings['CLOUDFLARE_TUNNEL_TOKEN']) { Compose stop tunnel }

  Write-Host '==> Restoring (all or nothing)'
  $db = if ($script:Settings['POSTGRES_DB']) { $script:Settings['POSTGRES_DB'] } else { 'xyratek' }
  try {
    Compose run --rm --no-deps dbtool pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error "--dbname=$db" /work/restore.dump
  }
  finally {
    Compose run --rm --no-deps dbtool rm -f /work/restore.dump
    Remove-Item -LiteralPath (Join-Path $LocalBackups $inside) -Force -ErrorAction SilentlyContinue
  }

  Write-Host '==> Updating the database and starting the apps'
  Compose run --rm --no-deps api node node_modules/@xyratek/db/dist/migrate.js
  Compose up -d --wait --wait-timeout 300
  Write-Host '==> Restored.' -ForegroundColor Green
}
catch {
  Write-Host "RESTORE FAILED: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'If the apps are stopped, start them again with update.ps1 -NoPull.'
  exit 1
}
finally { Stop-Transcript | Out-Null }
