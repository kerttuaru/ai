@echo off
title SplitMerge Live — First-Time Setup (Needs Internet Once)
cd /d "%~dp0"

echo.
echo ============================================================
echo   SplitMerge Live — First-Time Setup
echo   Run this ONCE while connected to internet.
echo   After this finishes, the app works 100%% offline forever!
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed.
  echo Download and install Node.js LTS from https://nodejs.org
  pause
  exit /b 1
)

echo Installing required packages...
call npm install
if errorlevel 1 (
  echo [ERROR] npm install failed. Check your internet connection and try again.
  pause
  exit /b 1
)

echo Building app for offline use...
call npm run build
if errorlevel 1 (
  echo [ERROR] Build failed.
  pause
  exit /b 1
)

echo.
echo [DONE] Ready for offline race day!
echo Next time in the forest, just double-click START_OFFLINE.bat.
echo.
pause
