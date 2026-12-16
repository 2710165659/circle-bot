$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'scripts/runtime.ps1')
. (Join-Path $PSScriptRoot 'scripts/dsh.ps1')
Import-ProjectEnvironment
New-Item -ItemType Directory -Force -Path $runtimeDirectory | Out-Null
$existing = @(Get-ManagedProcesses)
if ($existing.Count -gt 0) { Stop-ManagedProcesses -Entries $existing }

$entries = @()
try {
    $profileName = 'cicle-bot-profile'
    $dshCommand = Initialize-DshProfile -ProfileName $profileName
    $dshUrl = [uri]$env:CIRCLE_DSH_URL
    if ($dshUrl.Host -notin @('127.0.0.1', 'localhost') -or $dshUrl.Scheme -ne 'http') { throw 'CIRCLE_DSH_URL must use local HTTP for the managed DSH service.' }
    $backendPort = if ($env:CIRCLE_UI_PORT) { [int]$env:CIRCLE_UI_PORT } else { 3000 }
    $frontendPort = if ($env:CIRCLE_WEB_PORT) { [int]$env:CIRCLE_WEB_PORT } else { 5173 }
    $ports = @($dshUrl.Port, $backendPort, $frontendPort)
    if ([int]$env:CIRCLE_DSH_WEB_PORT) { $ports += [int]$env:CIRCLE_DSH_WEB_PORT }
    if (($ports | Sort-Object -Unique).Count -ne $ports.Count) { throw 'Configure distinct DSH, DSH proxy, backend and frontend ports.' }
    foreach ($port in $ports) {
        if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "Port $port is occupied by a process outside this launcher's state. Stop that instance first." }
    }
    $dshLaunchDirectory = Join-Path ([IO.Path]::GetTempPath()) ('circle-bot-dsh-' + [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($PSScriptRoot))).Substring(0, 12))
    New-Item -ItemType Directory -Force -Path $dshLaunchDirectory | Out-Null
    $entries += Start-ManagedService -Name 'dsh' -Executable 'node' -Arguments @("`"$dshCommand`"", '--profile', $profileName, '--port', "$($dshUrl.Port)", '--no-open') -Directory $dshLaunchDirectory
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
