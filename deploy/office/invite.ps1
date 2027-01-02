# Invites the first admin (and creates the "Xyratek Innovation" workspace the first time). Everyone after that
# is invited from Settings > Team and roles.
#   powershell -ExecutionPolicy Bypass -File deploy\office\invite.ps1 kishore@xyratek.in
param(
  [Parameter(Mandatory = $true)][string]$Email,
  [ValidateSet('admin', 'growth_manager', 'reviewer', 'viewer')][string]$Role = 'admin'
)
. "$PSScriptRoot\common.ps1"
$script:Settings = Read-Settings
Wait-Docker
Compose run --rm --no-deps api node node_modules/@xyratek/db/dist/invite.js $Email $Role
Write-Host "Invited $Email as $Role. They can now sign in with that Google account." -ForegroundColor Green
