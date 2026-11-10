$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

Remove-Item env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

$electronCmd = Join-Path $PSScriptRoot "node_modules\.bin\electron.cmd"
if (Test-Path $electronCmd) {
    & $electronCmd .
} else {
    npx electron .
}
