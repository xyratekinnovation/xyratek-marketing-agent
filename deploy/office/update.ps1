# Builds and starts everything, or updates it to the latest main (docs/office-pc.md). Run after every merge:
#   powershell -ExecutionPolicy Bypass -File deploy\office\update.ps1
# -NoPull: use the code as it is in the folder (for a copy without git).
param([switch]$NoPull)
. "$PSScriptRoot\common.ps1"
Start-Log 'update'
try {
  $script:Settings = Read-Settings
  Wait-Docker

  Push-Location $Repo
  try {
    $hasGit = (Get-Command git -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath (Join-Path $Repo '.git'))
    if ($hasGit -and -not $NoPull) {
      Write-Host '==> Getting the latest main'
      if ((Run git pull --ff-only origin main) -ne 0) { throw 'git pull failed. Is there a local change? Run "git status" in the project folder.' }
    }
    elseif (-not $NoPull) {
      Write-Host 'No git in this folder: using the code as it is.'
    }
    if ($hasGit) { $env:SENTRY_RELEASE = (& git rev-parse --short HEAD) }
  }
  finally { Pop-Location }

  Write-Host '==> Building (the first time takes 10 to 20 minutes)'
  Compose build --pull

  Write-Host '==> Starting the database and queue'
  Compose up -d --wait --wait-timeout 180 postgres valkey

  Write-Host '==> Updating the database'
  Compose run --rm --no-deps api node node_modules/@xyratek/db/dist/migrate.js

  Write-Host '==> Starting the apps'
  Compose up -d --remove-orphans --wait --wait-timeout 300

  $port = if ($script:Settings['APP_PORT']) { $script:Settings['APP_PORT'] } else { '3000' }
  $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/login" -TimeoutSec 30
  if ($response.StatusCode -ne 200) { throw "The dashboard answered $($response.StatusCode)." }

  $null = Run docker image prune --force --filter 'until=168h'
  $url = if ($script:Settings['APP_URL']) { $script:Settings['APP_URL'] } else { 'http://localhost:3000' }
  Write-Host "==> Running. Open $url" -ForegroundColor Green
}
catch {
  Write-Host "Update failed: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'The full log is in deploy\office\logs. The previous version keeps running if it was.'
  exit 1
}
finally { Stop-Transcript | Out-Null }
