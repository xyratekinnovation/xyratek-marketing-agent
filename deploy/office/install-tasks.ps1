# Sets Windows up to run the system by itself (docs/office-pc.md, step 6). Run once, in PowerShell opened with
# "Run as administrator", signed in as the Windows user who uses Docker Desktop:
#   powershell -ExecutionPolicy Bypass -File deploy\office\install-tasks.ps1
# -NoSleep also stops the PC from sleeping or hibernating while plugged in (the system stops while it sleeps).
param([switch]$NoSleep)
. "$PSScriptRoot\common.ps1"

$user = "$($env:USERDOMAIN)\$($env:USERNAME)"
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
# Runs only while this user is signed in (Docker Desktop is per user), without storing a password.
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2) -MultipleInstances IgnoreNew

function Action([string]$script) {
  New-ScheduledTaskAction -Execute $powershell `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $Office $script)`""
}

Register-ScheduledTask -TaskName 'Xyratek start' -Force -Principal $principal -Settings $settings `
  -Description 'Starts Docker Desktop and the Xyratek system when Windows signs in (deploy\office\start.ps1).' `
  -Action (Action 'start.ps1') -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $user) | Out-Null
Write-Host "OK  'Xyratek start' runs when $user signs in."

# StartWhenAvailable: if the PC was off at 23:30, the backup runs as soon as it is back.
Register-ScheduledTask -TaskName 'Xyratek backup' -Force -Principal $principal -Settings $settings `
  -Description 'Encrypted backup of the Xyratek database and settings (deploy\office\backup.ps1).' `
  -Action (Action 'backup.ps1') -Trigger (New-ScheduledTaskTrigger -Daily -At '23:30') | Out-Null
Write-Host "OK  'Xyratek backup' runs every night at 23:30 (or at the next start if the PC was off)."

if ($NoSleep) {
  $null = Run powercfg /change standby-timeout-ac 0
  $null = Run powercfg /change hibernate-timeout-ac 0
  Write-Host 'OK  The PC no longer sleeps or hibernates while plugged in. (The screen may still turn off.)'
}
Write-Host ''
Write-Host 'Also turn on in Docker Desktop: Settings > General > "Start Docker Desktop when you sign in".'
