$ErrorActionPreference = "Continue"
Set-Location -Path $PSScriptRoot

Remove-Item env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

$electronExe = Join-Path $PSScriptRoot "node_modules\electron\dist\electron.exe"
if (Test-Path $electronExe) {
    & $electronExe $PSScriptRoot
} else {
    npx electron $PSScriptRoot
}
