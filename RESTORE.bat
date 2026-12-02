@echo off
title Brow Beauty Hub - restore
rem Restores a chosen backup, after asking for confirmation and making a safety backup.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\bbh.ps1" restore
if errorlevel 1 (
  echo.
  echo Something went wrong. Read the message above, or see OWNER_GUIDE.md.
)
echo.
pause
