@echo off
title Brow Beauty Hub - admin
rem Opens the admin dashboard, starting everything first if it is not running.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\preview.ps1" admin
if errorlevel 1 (
  echo.
  echo Startup failed. Read the message above.
  pause
  exit /b 1
)
timeout /t 8 >nul 2>nul
exit /b 0
