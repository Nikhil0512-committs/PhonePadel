$ErrorActionPreference = 'Stop'
Import-Module "$PSHOME\Modules\Microsoft.PowerShell.Security"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$dir = Join-Path $env:LOCALAPPDATA 'PhonePadel'
$secret = Read-Host 'Neon pooled PostgreSQL connection string' -AsSecureString
if ($secret.Length -eq 0) { throw 'Connection string is empty.' }
$previous = $env:PHONEPADEL_DATABASE_URL
try {
  $env:PHONEPADEL_DATABASE_URL = [Net.NetworkCredential]::new('', $secret).Password
  node --import tsx --input-type=module -e "import {connectDatabase} from './server/accounts.ts'; try { const pool=await connectDatabase(); await pool.end() } catch(error) { console.error('Neon connection failed:',error.code || 'Check configuration'); process.exitCode=1 }"
  if ($LASTEXITCODE -ne 0) { throw 'No new connection string was saved.' }
  New-Item -Path $dir -ItemType Directory -Force | Out-Null
  $secret | ConvertFrom-SecureString | Set-Content -LiteralPath (Join-Path $dir 'neon.dpapi') -Encoding ascii
  Write-Host 'Connected. Reload the game after the server reports Account database ready.'
} finally {
  $env:PHONEPADEL_DATABASE_URL = $previous
  $secret.Dispose()
}
