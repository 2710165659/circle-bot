$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'scripts/runtime.ps1')
Import-ProjectEnvironment
New-Item -ItemType Directory -Force -Path $runtimeDirectory | Out-Null
$existing = @(Get-ManagedProcesses)
if ($existing.Count -gt 0) { Stop-ManagedProcesses -Entries $existing }

$entries = @()
try {
    $profileName = 'cicle-bot-profile'
    $profileTarget = Join-Path $env:DSH_HOME "profiles/$profileName"
    New-Item -ItemType Directory -Force -Path $profileTarget | Out-Null
    Copy-Item -Path (Join-Path $PSScriptRoot 'dsh-circle-bot/cicle-bot-profile/*') -Destination $profileTarget -Recurse -Force
    Push-Location $profileTarget
    try {
        & npm.cmd install --no-package-lock --no-audit --no-fund (Join-Path $PSScriptRoot 'dsh-circle-bot/dsh-plugin-circle-api') (Join-Path $PSScriptRoot 'dsh-circle-bot/dsh-plugin-mcp-server') (Join-Path $PSScriptRoot 'dsh-circle-bot/dsh-plugin-circle-web') (Join-Path $PSScriptRoot 'dsh-circle-bot/dsh-plugin-circle-model') *> (Join-Path $runtimeDirectory 'install.log')
        if ($LASTEXITCODE -ne 0) { throw 'Plugin installation failed. Check .local/runtime/install.log.' }
    } finally { Pop-Location }
    $dshUrl = [uri]$env:CIRCLE_DSH_URL
    if ($dshUrl.Host -notin @('127.0.0.1', 'localhost') -or $dshUrl.Scheme -ne 'http') { throw 'CIRCLE_DSH_URL must use local HTTP for the managed DSH service.' }
    $backendPort = if ($env:CIRCLE_UI_PORT) { [int]$env:CIRCLE_UI_PORT } else { 3000 }
    $frontendPort = if ($env:CIRCLE_WEB_PORT) { [int]$env:CIRCLE_WEB_PORT } else { 5173 }
    foreach ($port in @($dshUrl.Port, $backendPort, $frontendPort)) {
        if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "Port $port is occupied by a process outside this launcher's state. Stop that instance first." }
    }
    $dshCommand = (Get-Command dsh -ErrorAction Stop).Source
    $dshLaunchDirectory = Join-Path ([IO.Path]::GetTempPath()) ('circle-bot-dsh-' + [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($PSScriptRoot))).Substring(0, 12))
    New-Item -ItemType Directory -Force -Path $dshLaunchDirectory | Out-Null
    $entries += Start-ManagedService -Name 'dsh' -Executable 'cmd.exe' -Arguments @('/d', '/s', '/c', "`"`"$dshCommand`" --profile $profileName --port $($dshUrl.Port) --no-open`"") -Directory $dshLaunchDirectory
    $mainDirectory = Join-Path $PSScriptRoot 'main-circle-bot'
    $entries += Start-ManagedService -Name 'management' -Executable 'node' -Arguments @('--import', 'tsx', 'server/index.ts', '--dev') -Directory $mainDirectory
    $entries += Start-ManagedService -Name 'frontend' -Executable 'node' -Arguments @('node_modules/vite/bin/vite.js', '--port', "$frontendPort") -Directory $mainDirectory
    $entries | ConvertTo-Json | Set-Content -LiteralPath $runtimeState -Encoding utf8
    Wait-ServiceReady -Url "$($dshUrl.GetLeftPart([UriPartial]::Authority))/favicon.svg" -Headers @{ Authorization = "Bearer $env:CIRCLE_DSH_API_TOKEN" } -Entries $entries
    Wait-ServiceReady -Url "http://127.0.0.1:$backendPort/api/auth" -Headers @{} -Entries $entries
    Wait-ServiceReady -Url "http://127.0.0.1:$frontendPort/" -Headers @{} -Entries $entries
    Write-Output "Circle Bot http://127.0.0.1:$frontendPort"
} catch {
    if ($entries.Count -gt 0) { Stop-ManagedProcesses -Entries $entries }
    throw
}
