@echo off
chcp 65001 >nul
title 爆点内核工坊 KernelStudio V3 - 停止服务
cd /d "%~dp0"

echo ============================================================
echo   正在安全停止 爆点内核工坊 KernelStudio V3 ...
echo ============================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop.ps1"

echo.
echo 窗口将在 2 秒后自动关闭...
if not "%KERNELSTUDIO_NO_BROWSER%"=="1" powershell -NoProfile -Command "Start-Sleep -Seconds 2"
exit /b 0