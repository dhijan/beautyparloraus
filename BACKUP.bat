@echo off
title Brow Beauty Hub - backup
rem Backs up the database and uploaded pictures into the backups folder.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\bbh.ps1" backup
if errorlevel 1 (
  echo.
  echo Something went wrong. Read the message above, or see OWNER_GUIDE.md.
)
echo.
pause
