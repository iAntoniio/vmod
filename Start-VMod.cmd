@echo off
title V-Mod
cd /d "%~dp0"
set "VOID_DATA_DIR=%~dp0data"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is missing. Install Node.js 24 from https://nodejs.org.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies ...
  call npm.cmd ci --no-fund --no-audit
  if errorlevel 1 (
    echo Installation failed. Check your internet connection.
    pause
    exit /b 1
  )
)
if not exist dist\index.html (
  echo Building the dashboard ...
  call npm.cmd run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo.
echo V-Mod: http://localhost:4317
echo Keep this window open. Press Ctrl+C to stop.
echo.
node server\index.mjs --open
pause
