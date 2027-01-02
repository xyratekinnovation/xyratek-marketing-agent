# First-time setup on the office PC (docs/office-pc.md, step 3). Safe to run again: it only fills in what is
# empty and never changes a password or key that is already set.
#   powershell -ExecutionPolicy Bypass -File deploy\office\setup.ps1
. "$PSScriptRoot\common.ps1"

Write-Host 'Checking Docker Desktop...'
Wait-Docker -Minutes 5

if (-not (Test-Path -LiteralPath $EnvFile)) {
  Copy-Item -LiteralPath (Join-Path $Office '.env.example') -Destination $EnvFile
  Write-Host 'Created deploy\office\.env from the example.'
}

$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function New-Bytes([int]$n) { $b = New-Object byte[] $n; $rng.GetBytes($b); return , $b }
function New-Hex([int]$n) { return ((New-Bytes $n) | ForEach-Object { $_.ToString('x2') }) -join '' }
function New-Passphrase {
  # Easy to write down: 6 groups of 5, no look-alike characters (about 148 bits).
  $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  $groups = for ($g = 0; $g -lt 6; $g++) {
    -join ((New-Bytes 5) | ForEach-Object { $alphabet[$_ % $alphabet.Length] })
  }
  return $groups -join '-'
}

$makers = [ordered]@{
  POSTGRES_PASSWORD  = { New-Hex 24 }
  REDIS_PASSWORD     = { New-Hex 24 }
  BETTER_AUTH_SECRET = { New-Hex 32 }
  MAILBOX_TOKEN_KEY  = { [Convert]::ToBase64String((New-Bytes 32)) }
  BACKUP_PASSPHRASE  = { New-Passphrase }
}

$lines = [System.Collections.Generic.List[string]](Get-Content -LiteralPath $EnvFile)
$filled = @()
$newPassphrase = $null
foreach ($key in $makers.Keys) {
  $index = -1
  for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match "^\s*$key=") { $index = $i; break } }
  $current = if ($index -ge 0) { ($lines[$index] -replace "^\s*$key=", '').Trim().Trim("'").Trim('"') } else { '' }
  if ($current) { continue }
  $value = & $makers[$key]
  if ($index -ge 0) { $lines[$index] = "$key=$value" } else { $lines.Add("$key=$value") }
  $filled += $key
  if ($key -eq 'BACKUP_PASSPHRASE') { $newPassphrase = $value }
}
Write-Utf8 -Path $EnvFile -Lines $lines

# Only this Windows user may read the settings file.
$null = Run icacls $EnvFile /inheritance:r /grant:r "$($env:USERDOMAIN)\$($env:USERNAME):(M)"

if ($filled.Count) { Write-Host ('Filled in: ' + ($filled -join ', ')) } else { Write-Host 'All passwords and keys were already set.' }

if ($newPassphrase) {
  Write-Host ''
  Write-Host '=================================================================' -ForegroundColor Yellow
  Write-Host ' BACKUP PASSPHRASE (shown once). Write it down now and keep it' -ForegroundColor Yellow
  Write-Host ' away from this PC: a password manager, or paper in the office safe.' -ForegroundColor Yellow
  Write-Host ' Without it, no backup can ever be opened.' -ForegroundColor Yellow
  Write-Host ''
  Write-Host "   $newPassphrase" -ForegroundColor White
  Write-Host '=================================================================' -ForegroundColor Yellow
  do { $answer = Read-Host 'Type SAVED once it is written down' } while ($answer -ne 'SAVED')
  Clear-Host
}

$s = Read-Settings
$missing = @('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET') | Where-Object { -not $s[$_] }
$later = @('GEMINI_API_KEY', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'BACKUP_DIR') | Where-Object { -not $s[$_] }
Write-Host ''
if ($missing) { Write-Host ("Needed before the first start: " + ($missing -join ', ')) -ForegroundColor Yellow }
if ($later) { Write-Host ("Can be added later: " + ($later -join ', ')) }
Write-Host 'Open deploy\office\.env in Notepad to fill them in, then run update.ps1.'
