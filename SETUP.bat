@echo off
title Brow Beauty Hub - setup
rem First-time setup: checks Docker Desktop, creates settings, builds and starts everything, and creates the owner's admin account.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\bbh.ps1" setup
if errorlevel 1 (
  echo.
  echo Something went wrong. Read the message above, or see OWNER_GUIDE.md.
)
echo.
pause
