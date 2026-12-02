@echo off
title Brow Beauty Hub - stop
rem Stops everything. All bookings, orders and pictures are kept.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\bbh.ps1" stop
if errorlevel 1 (
  echo.
  echo Something went wrong. Read the message above, or see OWNER_GUIDE.md.
)
echo.
pause
