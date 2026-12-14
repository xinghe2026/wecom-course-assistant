@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"
title WeCom Course Assistant

set "NODE_EXE="
if exist "runtime\node.exe" set "NODE_EXE=%CD%\runtime\node.exe"
if not defined NODE_EXE (
  for /f "delims=" %%I in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"
)
if not defined NODE_EXE (
  echo [Setup] Node.js runtime not found. Downloading portable runtime...
  powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\bootstrap-node.ps1"
  if exist "runtime\node.exe" set "NODE_EXE=%CD%\runtime\node.exe"
)
if not defined NODE_EXE goto :fail

if not exist "node_modules\playwright\package.json" (
  echo [Setup] First run: installing dependencies, please wait...
  if exist "runtime\npm.cmd" (
    call "runtime\npm.cmd" install --no-audit --no-fund
  ) else (
    call npm install --no-audit --no-fund
  )
  if errorlevel 1 goto :fail
)

"%NODE_EXE%" "scripts\launch.mjs" %*
set "EXITCODE=%ERRORLEVEL%"
if not "%~1"=="" exit /b %EXITCODE%

echo.
if "%EXITCODE%"=="0" echo Finished. Press any key to close this window.
if not "%EXITCODE%"=="0" echo Failed with exit code %EXITCODE%. Press any key to close this window.
pause >nul
exit /b %EXITCODE%

:fail
echo Setup failed. Check your network connection and try again.
if "%~1"=="" pause
exit /b 1
