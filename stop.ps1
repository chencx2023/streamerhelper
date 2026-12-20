# KernelStudio V3 Windows PowerShell 停止脚本（仅停止本服务记录的 PID）
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RuntimeFile = Join-Path $RootDir "data\runtime.json"

if (-not (Test-Path $RuntimeFile)) {
    Write-Host "[KernelStudio] 未找到运行记录 data\runtime.json，无需停止。"
    exit 0
}

$info = Get-Content $RuntimeFile -Raw | ConvertFrom-Json
foreach ($key in @("frontend_pid", "dsh_pid", "backend_pid")) {
    $pidVal = $info.$key
    if ($pidVal) {
        try {
            & taskkill /PID $pidVal /T /F 2>$null | Out-Null
            Write-Host "[KernelStudio] 已停止 $key 进程树 (PID $pidVal)"
        } catch {}
    }
}
Remove-Item $RuntimeFile -Force -ErrorAction SilentlyContinue
Write-Host "[KernelStudio] 三服务已安全停止。"
