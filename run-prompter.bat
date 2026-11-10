@echo off
title Notch Teleprompter
cd /d "%~dp0"

echo Starting Notch Teleprompter...
set ELECTRON_RUN_AS_NODE=

if exist "%~dp0node_modules\electron\dist\electron.exe" (
    "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
    goto done
)

if exist "%~dp0node_modules\.bin\electron.cmd" (
    call "%~dp0node_modules\.bin\electron.cmd" "%~dp0."
    goto done
)

call npx electron "%~dp0."

:done
if %ERRORLEVEL% neq 0 (
    echo.
    echo Application exited with error code %ERRORLEVEL%.
    pause
)
