@echo off
title Brow Beauty Hub - stop
rem Stops the preview website, API and database container. No data is deleted.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\preview.ps1" stop
if errorlevel 1 (
  echo.
  echo Stopping failed. Read the message above.
  pause
  exit /b 1
)
timeout /t 5 >nul 2>nul
exit /b 0
