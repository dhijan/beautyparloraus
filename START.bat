@echo off
title Brow Beauty Hub - start
rem Starts the website, admin dashboard and database, then opens the website.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\bbh.ps1" start
if errorlevel 1 (
  echo.
  echo Something went wrong. Read the message above, or see OWNER_GUIDE.md.
)
echo.
pause
