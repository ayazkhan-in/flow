$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

Write-Host "Launching Notch Dynamic Island Teleprompter..." -ForegroundColor Cyan

# Remove ELECTRON_RUN_AS_NODE if present
Remove-Item env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

$electron = (node -e "process.stdout.write(require('electron'))")
Start-Process -FilePath $electron -ArgumentList "."
Write-Host "Notch Prompter running in background!" -ForegroundColor Green
