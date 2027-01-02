# Run by the "Xyratek start" task when Windows signs in (install-tasks.ps1): starts Docker Desktop if needed and
# brings everything up as it was. Containers also restart by themselves; this covers a Docker Desktop that did
# not start on its own.
. "$PSScriptRoot\common.ps1"
Start-Log 'start'
try {
  $script:Settings = Read-Settings
  Wait-Docker -Minutes 15
  Compose up -d --wait --wait-timeout 300
  Write-Host 'Running.'
}
catch {
  Write-Host "Start failed: $($_.Exception.Message)"
  exit 1
}
finally { Stop-Transcript | Out-Null }
