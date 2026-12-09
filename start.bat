@echo off
rem Double-click to start Dashboard Automation. The browser opens by itself; keep this window open while you use the app.
title Dashboard Automation
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\dev.ps1" -Open
echo.
echo Press any key to close this window.
pause >nul
