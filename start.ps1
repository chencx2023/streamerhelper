# KernelStudio V3 Windows PowerShell 一键启动脚本（FastAPI + DeepSeek-Harness + Next.js）
$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

New-Item -ItemType Directory -Force -Path data, data\backups, data\logs, data\video_keyframes | Out-Null

$PyBin = Join-Path $RootDir "backend\.venv\Scripts\python.exe"
$AlembicBin = Join-Path $RootDir "backend\.venv\Scripts\alembic.exe"

if (-not (Test-Path $PyBin)) {
    Write-Host "[KernelStudio] 创建 Python 虚拟环境并安装依赖..."
    python -m venv backend\.venv
    & $PyBin -m pip install -r backend\requirements.txt
}

if (-not (Test-Path "dsh-workspace\node_modules")) {
    Write-Host "[KernelStudio] 安装 DSH Agent 运行时依赖..."
    Push-Location dsh-workspace
    npm.cmd install
    Pop-Location
}

if (-not (Test-Path "frontend\node_modules")) {
    Write-Host "[KernelStudio] 安装前端依赖..."
    Push-Location frontend
    npm.cmd install
    Pop-Location
}

function Find-FreePort([int]$StartPort, [int[]]$ReservedPorts = @()) {
    $activePorts = @([System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | ForEach-Object { $_.Port })
    $port = $StartPort
    while ($port -lt 65500) {
        if (($activePorts -contains $port) -or ($ReservedPorts -contains $port)) {
            $port++
            continue
        }
        $listener = $null
        try {
            $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $port)
            $listener.Server.ExclusiveAddressUse = $true
            $listener.Start()
            $listener.Stop()
            return $port
        } catch {
            if ($listener) { try { $listener.Stop() } catch {} }
            $port++
        }
    }
    throw "未找到空闲端口"
}

$DefaultBackendPort = if ($env:KERNELSTUDIO_PORT) { [int]$env:KERNELSTUDIO_PORT } else { 8000 }
$DefaultDshPort = if ($env:DSH_PORT) { [int]$env:DSH_PORT } else { 3080 }
$DefaultFrontendPort = if ($env:FRONTEND_PORT) { [int]$env:FRONTEND_PORT } else { 3000 }

$BackendPort = Find-FreePort $DefaultBackendPort @()
$DshPort = Find-FreePort $DefaultDshPort @($BackendPort)
$FrontendPort = Find-FreePort $DefaultFrontendPort @($BackendPort, $DshPort)

$env:KERNELSTUDIO_HOST = "127.0.0.1"
$env:KERNELSTUDIO_PORT = "$BackendPort"
$env:BACKEND_INTERNAL_URL = "http://127.0.0.1:$BackendPort"
$env:DSH_HOST = "127.0.0.1"
$env:DSH_PORT = "$DshPort"
$env:DSH_INTERNAL_URL = "http://127.0.0.1:$DshPort"
$env:KERNELSTUDIO_ALLOWED_ORIGINS = "http://127.0.0.1:$FrontendPort,http://localhost:$FrontendPort,http://127.0.0.1:$DshPort"

Write-Host "[KernelStudio] 执行数据库迁移..."
Push-Location backend
& $AlembicBin upgrade head
Pop-Location

if (-not (Test-Path "frontend\.next")) {
    Write-Host "[KernelStudio] 构建前端生产包..."
    Push-Location frontend
    npm.cmd run build
    Pop-Location
}

Write-Host "[KernelStudio] 启动 FastAPI 后端 http://127.0.0.1:$BackendPort ..."
$BackendProc = Start-Process -FilePath $PyBin -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$BackendPort" `
    -WorkingDirectory (Join-Path $RootDir "backend") `
    -RedirectStandardOutput (Join-Path $RootDir "data\logs\backend.log") `
    -RedirectStandardError (Join-Path $RootDir "data\logs\backend.err.log") `
    -PassThru -WindowStyle Hidden

Write-Host "[KernelStudio] 启动 DSH Agent 内核 http://127.0.0.1:$DshPort ..."
$DshProc = Start-Process -FilePath "node" -ArgumentList "server.mjs" `
    -WorkingDirectory (Join-Path $RootDir "dsh-workspace") `
    -RedirectStandardOutput (Join-Path $RootDir "data\logs\dsh.log") `
    -RedirectStandardError (Join-Path $RootDir "data\logs\dsh.err.log") `
    -PassThru -WindowStyle Hidden

Write-Host "[KernelStudio] 启动 Next.js 前端 http://127.0.0.1:$FrontendPort ..."
$FrontendProc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "npx next start -H 127.0.0.1 -p $FrontendPort" `
    -WorkingDirectory (Join-Path $RootDir "frontend") `
    -RedirectStandardOutput (Join-Path $RootDir "data\logs\frontend.log") `
    -RedirectStandardError (Join-Path $RootDir "data\logs\frontend.err.log") `
    -PassThru -WindowStyle Hidden

@{
    backend_pid = $BackendProc.Id
    dsh_pid = $DshProc.Id
    frontend_pid = $FrontendProc.Id
    backend_port = $BackendPort
    dsh_port = $DshPort
    frontend_port = $FrontendPort
} | ConvertTo-Json | Set-Content -Path (Join-Path $RootDir "data\runtime.json") -Encoding UTF8

$Ready = $false
for ($i = 0; $i -lt 35; $i++) {
    try {
        $h1 = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$BackendPort/api/health" -TimeoutSec 2
        $h2 = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$DshPort/health" -TimeoutSec 2
        $h3 = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$FrontendPort/" -TimeoutSec 2
        if ($h1.StatusCode -eq 200 -and $h2.StatusCode -eq 200 -and $h3.StatusCode -eq 200) {
            $Ready = $true
            break
        }
    } catch {
        Start-Sleep -Seconds 1
    }
}

if ($Ready) {
    Write-Host "============================================================"
    Write-Host " 爆点内核工坊 KernelStudio V3 已就绪！"
    Write-Host " 访问地址: http://127.0.0.1:$FrontendPort"
    Write-Host " DSH 内核: http://127.0.0.1:$DshPort/health"
    Write-Host " 后端健康: http://127.0.0.1:$BackendPort/api/health"
    Write-Host " 停止服务: .\stop.ps1"
    Write-Host "============================================================"
} else {
    Write-Error "启动超时，请查看 data\logs\ 下的 backend / dsh / frontend 日志"
    exit 1
}
