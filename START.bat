@echo off
title Brow Beauty Hub - start
rem Starts Docker (if needed), the preview database, API and website, then opens the site.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\preview.ps1" start
if errorlevel 1 (
  echo.
  echo Startup failed. Read the message above.
  pause
  exit /b 1
)
timeout /t 8 >nul 2>nul
exit /b 0
