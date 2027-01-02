# Shared by the office PC scripts (docs/office-pc.md). Not run on its own: each script starts with
#   . "$PSScriptRoot\common.ps1"
# Works in Windows PowerShell 5.1 (built into Windows) and PowerShell 7.
$ErrorActionPreference = 'Stop'
$Office = $PSScriptRoot
$Repo = (Resolve-Path (Join-Path $Office '..\..')).Path
$EnvFile = Join-Path $Office '.env'
$ComposeFile = Join-Path $Office 'compose.yml'
$LocalBackups = Join-Path $Office 'backups'
$Logs = Join-Path $Office 'logs'

# The settings in deploy\office\.env, as a table. Values are never printed by these scripts.
function Read-Settings {
  if (-not (Test-Path -LiteralPath $EnvFile)) {
    throw "deploy\office\.env is missing. Run setup.ps1 first."
  }
  $settings = @{}
  foreach ($line in Get-Content -LiteralPath $EnvFile) {
    if ($line -match '^\s*([A-Z][A-Z0-9_]*)=(.*)$') {
      $settings[$Matches[1]] = $Matches[2].Trim().Trim("'").Trim('"')
    }
  }
  return $settings
}

# Runs a program (docker, git...) and returns its exit code. Its output goes to the screen and the log as plain
# text: Windows PowerShell 5.1 would otherwise treat Docker's and git's normal progress messages as errors.
function Run {
  $ErrorActionPreference = 'Continue'
  $exe, $rest = $args
  & $exe @rest 2>&1 | ForEach-Object { "$_" } | Out-Host
  return $LASTEXITCODE
}

# docker compose for the office PC, with the tunnel switched on when its token is set. Stops on failure.
# Simple function on purpose: arguments such as -d pass straight through to docker.
function Compose {
  $base = @('compose', '-f', $ComposeFile, '--env-file', $EnvFile)
  if ($script:Settings -and $script:Settings['CLOUDFLARE_TUNNEL_TOKEN']) { $base += @('--profile', 'tunnel') }
  $code = Run docker @base @args
  if ($code -ne 0) { throw "docker compose $($args -join ' ') failed (exit code $code)." }
}

# Waits until Docker Desktop answers, starting it if it is not running. Gives up after $Minutes.
function Wait-Docker {
  param([int]$Minutes = 10)
  $deadline = (Get-Date).AddMinutes($Minutes)
  $started = $false
  $ErrorActionPreference = 'Continue'
  while ($true) {
    & docker info *> $null
    if ($LASTEXITCODE -eq 0) { return }
    if (-not $started) {
      $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
      if (Test-Path -LiteralPath $desktop) {
        Write-Host 'Starting Docker Desktop...'
        Start-Process -FilePath $desktop | Out-Null
      }
      else {
        throw 'Docker Desktop is not installed. Install it from https://www.docker.com/products/docker-desktop/ first.'
      }
      $started = $true
    }
    if ((Get-Date) -gt $deadline) { throw "Docker Desktop did not start within $Minutes minutes." }
    Start-Sleep -Seconds 10
  }
}

# Writes a text file as UTF-8 without a byte-order mark (Docker reads .env files this way).
function Write-Utf8 {
  param([string]$Path, [string[]]$Lines)
  [System.IO.File]::WriteAllLines($Path, $Lines, (New-Object System.Text.UTF8Encoding $false))
}

# Keeps a log of each run in deploy\office\logs, and the last 60 logs of each kind.
function Start-Log {
  param([string]$Name)
  New-Item -ItemType Directory -Force -Path $Logs | Out-Null
  $old = Get-ChildItem -LiteralPath $Logs -Filter "$Name-*.log" | Sort-Object LastWriteTime -Descending | Select-Object -Skip 60
  $old | Remove-Item -Force -ErrorAction SilentlyContinue
  Start-Transcript -LiteralPath (Join-Path $Logs ("$Name-" + (Get-Date -Format 'yyyy-MM-dd_HHmmss') + '.log')) | Out-Null
}
