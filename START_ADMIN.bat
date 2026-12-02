@echo off
title Brow Beauty Hub - admin
rem Starts everything if needed, then opens the admin dashboard.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\bbh.ps1" start -NoBrowser
if errorlevel 1 (
  echo.
  echo Something went wrong. Read the message above.
  pause
  exit /b 1
)
for /f "tokens=2 delims==" %%p in ('findstr /b "WEBSITE_PORT=" .env') do set PORT=%%p
if "%PORT%"=="" set PORT=8080
start "" "http://localhost:%PORT%/admin"
