@echo off
chcp 65001 >nul
title 爆点内核工坊 KernelStudio 2.0 - 停止服务
cd /d "%~dp0"

echo ============================================================
echo   正在安全停止 爆点内核工坊 KernelStudio 2.0 ...
echo ============================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop.ps1"

echo.
echo 窗口将在 3 秒后自动关闭...
timeout /t 3 >nul
exit /b 0
