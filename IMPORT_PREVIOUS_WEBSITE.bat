@echo off
title Brow Beauty Hub - bring over the previous website's data
rem Copies bookings, orders, products, services, stock and reviews from the
rem previous version of the website (still in Docker on this computer) into
rem this installation. Asks first and makes a safety backup. The previous
rem website is only read, never changed.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\bbh.ps1" import-previous
if errorlevel 1 (
  echo.
  echo Something went wrong. Read the message above, or see OWNER_GUIDE.md.
)
echo.
pause
