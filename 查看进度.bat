@echo off
chcp 65001 >nul
cd /d "%~dp0"
call "启动助手.bat" status
echo.
pause
