# Teste un vrai commit sur Toky-Andry/Git_mobile.
# Le token est demande sans l'afficher, puis efface de la session a la fin.
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-push.ps1
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-push.ps1 --log

param([switch]$Log)

Set-Location (Split-Path $PSScriptRoot -Parent)

$secure = Read-Host -AsSecureString "Token GitHub (colle puis Entree)"
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:GITHUB_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}

$argsList = @('scripts/test-commit.mjs', 'Toky-Andry/Git_mobile', '--push')
if ($Log) { $argsList += '--log' }

try {
  node @argsList
  $code = $LASTEXITCODE
} finally {
  Remove-Item Env:GITHUB_TOKEN -ErrorAction SilentlyContinue
}

if ($code -ne 0) { exit $code }
