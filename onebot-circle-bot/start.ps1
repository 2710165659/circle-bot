$ErrorActionPreference = 'Stop'
$projectPath = $PSScriptRoot
$stateDirectory = Join-Path $projectPath '.local'
$statePath = Join-Path $stateDirectory 'management-process.json'
$environmentPath = Join-Path $projectPath '.env'
$port = & node "--env-file-if-exists=$environmentPath" '-p' 'process.env.CIRCLE_UI_PORT || "3000"'
if ($LASTEXITCODE -ne 0) {
    throw 'Unable to read the management console port.'
}
$url = "http://127.0.0.1:$port"
if (Test-Path -LiteralPath $statePath) {
    $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
    $existing = Get-Process -Id $state.ProcessId -ErrorAction SilentlyContinue
    if ($existing -and $existing.StartTime.ToUniversalTime().Ticks.ToString() -eq $state.StartTime) {
        Write-Output "Circle Bot is already running. PID $($existing.Id)."
        if ($state.Url) { Write-Output "Management console $($state.Url)" }
        else { Write-Output "Management console $url" }
        Write-Output 'Stop with .\stop.ps1. Foreground output with npm run serve.'
        return
    }
}

$serverPath = Join-Path $projectPath 'dist/server/index.js'
$frontendPath = Join-Path $projectPath 'dist/web/index.html'
if (-not (Test-Path -LiteralPath $serverPath -PathType Leaf) -or -not (Test-Path -LiteralPath $frontendPath -PathType Leaf)) {
    throw 'Run npm ci and npm run build before starting the management console.'
}

New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
$server = Start-Process -FilePath 'node' -ArgumentList '--env-file-if-exists=.env', "`"$serverPath`"" `
    -WorkingDirectory $projectPath -WindowStyle Hidden -PassThru
Start-Sleep -Milliseconds 500
if ($server.HasExited) {
    throw 'The management console exited during startup. Run npm run serve to inspect the error.'
}
[pscustomobject]@{
    ProcessId = $server.Id
    StartTime = $server.StartTime.ToUniversalTime().Ticks.ToString()
    Url = $url
} | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding utf8
Write-Output "Circle Bot PID $($server.Id)."
Write-Output "Management console $url"
Write-Output "Port $port"
Write-Output 'Stop with .\stop.ps1. Foreground output with npm run serve.'
