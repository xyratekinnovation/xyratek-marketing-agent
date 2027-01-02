# A quick health check of the office PC (docs/office-pc.md, "Weekly check"):
#   powershell -ExecutionPolicy Bypass -File deploy\office\status.ps1
. "$PSScriptRoot\common.ps1"
$script:Settings = Read-Settings
$ok = $true
function Say([bool]$good, [string]$text) {
  if ($good) { Write-Host "  OK    $text" -ForegroundColor Green } else { Write-Host "  CHECK $text" -ForegroundColor Yellow; $script:ok = $false }
}

Write-Host 'Xyratek on this PC'
& docker info *> $null
$dockerUp = $LASTEXITCODE -eq 0
Say $dockerUp 'Docker Desktop is running'
if ($dockerUp) {
  Compose ps --format 'table {{.Service}}\t{{.Status}}'
  $port = if ($script:Settings['APP_PORT']) { $script:Settings['APP_PORT'] } else { '3000' }
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/login" -TimeoutSec 15
    Say ($r.StatusCode -eq 200) "The dashboard answers on port $port"
  }
  catch { Say $false "The dashboard does not answer on port $port. Run start.ps1, or update.ps1 -NoPull." }
}

$newest = Get-ChildItem -LiteralPath $LocalBackups -Filter 'xyratek-db-*.xybk' -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($newest) {
  $hours = [math]::Round(((Get-Date) - $newest.LastWriteTime).TotalHours)
  Say ($hours -le 30) "Last backup $hours hours ago ($($newest.Name))"
}
else { Say $false 'No backup yet. Run backup.ps1.' }
$dest = $script:Settings['BACKUP_DIR']
if ($dest) {
  $copied = $newest -and (Test-Path -LiteralPath (Join-Path $dest $newest.Name))
  Say $copied "The last backup is in $dest"
}
else { Say $false 'BACKUP_DIR is empty: backups stay on this PC only' }

foreach ($task in @('Xyratek start', 'Xyratek backup')) {
  $t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
  Say ($null -ne $t) "Scheduled task '$task'"
}
Say ([bool]$script:Settings['GEMINI_API_KEY']) 'Free AI key (GEMINI_API_KEY) is set'
Say ($script:Settings['GMAIL_CLIENT_ID'] -and $script:Settings['GMAIL_CLIENT_SECRET']) 'Gmail client for sending is set'
$free = [math]::Round((Get-PSDrive -Name ($env:SystemDrive.TrimEnd(':'))).Free / 1GB)
Say ($free -ge 20) "$free GB free on $env:SystemDrive"
if ($ok) { Write-Host 'All good.' -ForegroundColor Green } else { Write-Host 'Something needs a look (see CHECK above, and docs/office-pc.md).' -ForegroundColor Yellow }
