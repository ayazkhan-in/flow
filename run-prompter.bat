@echo off
title Notch
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
if exist "%~dp0node_modules\.bin\electron.cmd" (
    call "%~dp0node_modules\.bin\electron.cmd" .
) else (
    call npx electron .
)
if errorlevel 1 pause
