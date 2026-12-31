@echo off
title SplitMerge Live — Offline Orienteering Results Merger
cd /d "%~dp0"

echo.
echo ============================================================
echo   Starting SplitMerge Live (Offline Ethernet Ready)...
echo   Keep this black window open during the race!
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this computer.
  echo Install Node.js LTS once while you have internet, then try again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [ERROR] First-time setup has not been run yet.
  echo Double-click SETUP_FIRST_TIME.bat while you have internet first.
  pause
  exit /b 1
)

start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3000"
call npx --no-install tsx server.ts
pause
