@echo off
chcp 65001 >nul
title 爆点内核工坊 KernelStudio V3 - 启动器
cd /d "%~dp0"

echo ============================================================
echo   爆点内核工坊 KernelStudio V3 一键启动
echo   (FastAPI + DeepSeek-Harness + Next.js)
echo ============================================================
echo.

rem 1. 检查是否已在运行，若三服务均在运行则直接打开浏览器，避免重复启动多份进程
powershell -NoProfile -ExecutionPolicy Bypass -Command "$rt = Join-Path '%~dp0' 'data\runtime.json'; if (Test-Path $rt) { try { $info = Get-Content $rt -Raw | ConvertFrom-Json; $h = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $info.backend_port + '/api/health') -TimeoutSec 2; $d = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $info.dsh_port + '/health') -TimeoutSec 2; $f = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $info.frontend_port + '/') -TimeoutSec 2; if ($h.StatusCode -eq 200 -and $d.StatusCode -eq 200 -and $f.StatusCode -eq 200) { Write-Host ('[KernelStudio] 三服务已在运行：http://127.0.0.1:' + $info.frontend_port); if ($env:KERNELSTUDIO_NO_BROWSER -ne '1') { Start-Process ('http://127.0.0.1:' + $info.frontend_port) }; exit 10 } } catch {} }; exit 0"

if "%errorlevel%"=="10" (
    echo 已为你直接打开浏览器页面！
    powershell -NoProfile -Command "Start-Sleep -Seconds 2"
    exit /b 0
)

rem 2. 启动 FastAPI + DSH + Next.js 三服务
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
if not "%errorlevel%"=="0" (
    echo.
    echo [错误] 启动失败，请查看上方报错信息或 data\logs\ 目录日志。
    if not "%KERNELSTUDIO_NO_BROWSER%"=="1" pause
    exit /b 1
)

rem 3. 读取实际分配的前端端口并自动打开默认浏览器
powershell -NoProfile -ExecutionPolicy Bypass -Command "$rt = Join-Path '%~dp0' 'data\runtime.json'; $port = 3000; if (Test-Path $rt) { try { $port = (Get-Content $rt -Raw | ConvertFrom-Json).frontend_port } catch {} }; Write-Host ('正在为你打开浏览器：http://127.0.0.1:' + $port); if ($env:KERNELSTUDIO_NO_BROWSER -ne '1') { Start-Process ('http://127.0.0.1:' + $port) }"

echo.
echo 三服务已在后台运行，关闭本窗口不会停止服务。
echo 如需停止服务，双击「停止-KernelStudio.bat」即可。
if not "%KERNELSTUDIO_NO_BROWSER%"=="1" powershell -NoProfile -Command "Start-Sleep -Seconds 3"
exit /b 0