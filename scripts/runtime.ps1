$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path $PSScriptRoot -Parent
$runtimeDirectory = Join-Path $repositoryRoot '.local/runtime'
$runtimeState = Join-Path $runtimeDirectory 'processes.json'

function Get-ManagedProcesses {
    if (-not (Test-Path -LiteralPath $runtimeState)) { return @() }
    $entries = @(Get-Content -LiteralPath $runtimeState -Raw | ConvertFrom-Json)
    foreach ($entry in $entries) {
        $process = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
        if ($process -and $process.StartTime.ToUniversalTime().Ticks.ToString() -eq $entry.StartTime) { $entry }
    }
}

function Stop-ManagedProcesses {
    param([object[]]$Entries)
    foreach ($entry in $Entries) {
        $process = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
        if ($process -and $process.StartTime.ToUniversalTime().Ticks.ToString() -eq $entry.StartTime) {
            & taskkill.exe /PID $entry.ProcessId /T /F 2>&1 | Out-Null
        }
    }
    if (Test-Path -LiteralPath $runtimeState) { Remove-Item -LiteralPath $runtimeState -Force }
}

function Import-ProjectEnvironment {
    $environmentFile = Join-Path $repositoryRoot '.env'
    if (-not (Test-Path -LiteralPath $environmentFile)) { throw 'Create the repository root .env from .env.example first.' }
    $parsed = & node --input-type=module -e 'import {readFileSync} from "node:fs"; import {parseEnv} from "node:util"; console.log(JSON.stringify(parseEnv(readFileSync(process.argv[1], "utf8"))))' $environmentFile
    if ($LASTEXITCODE -ne 0) { throw 'Failed to parse root .env.' }
    $values = $parsed | ConvertFrom-Json -AsHashtable
    foreach ($key in $values.Keys) { [Environment]::SetEnvironmentVariable($key, $values[$key], 'Process') }
    foreach ($required in @('DSH_HOME', 'DSH_PORT', 'CIRCLE_UI_PORT', 'CIRCLE_WEB_PORT', 'CIRCLE_DATA_DIR', 'CIRCLE_DSH_API_TOKEN', 'CIRCLE_DSH_MCP_TOKEN')) {
        if (-not $values.ContainsKey($required) -or [string]::IsNullOrWhiteSpace($values[$required])) { throw "Set $required in the repository root .env." }
    }
    if ($values.CIRCLE_DSH_API_TOKEN -ne $values.CIRCLE_DSH_MCP_TOKEN) { throw 'CIRCLE_DSH_API_TOKEN and CIRCLE_DSH_MCP_TOKEN must match because both protect the MCP endpoint.' }
    foreach ($portName in @('DSH_PORT', 'CIRCLE_UI_PORT', 'CIRCLE_WEB_PORT')) {
        $portValue = 0
        if (-not [int]::TryParse($values[$portName], [ref]$portValue) -or $portValue -lt 1 -or $portValue -gt 65535) { throw "Invalid $portName in root .env." }
    }
    $proxyPort = 48000
    if ($values.ContainsKey('CIRCLE_DSH_WEB_PORT') -and (-not [int]::TryParse($values.CIRCLE_DSH_WEB_PORT, [ref]$proxyPort) -or $proxyPort -lt 0 -or $proxyPort -gt 65535)) {
        throw 'Invalid CIRCLE_DSH_WEB_PORT in root .env.'
    }
    if ($proxyPort -eq 0 -and $env:CIRCLE_PUBLIC_ORIGIN) { throw 'Set a fixed CIRCLE_DSH_WEB_PORT for server access.' }
    $env:CIRCLE_DSH_WEB_PORT = "$proxyPort"
    $env:CIRCLE_DSH_URL = "http://127.0.0.1:$($values.DSH_PORT)"
    $env:DSH_HOME = [IO.Path]::GetFullPath($values.DSH_HOME, $repositoryRoot)
    $env:CIRCLE_DATA_DIR = [IO.Path]::GetFullPath($(if ($values.CIRCLE_DATA_DIR) { $values.CIRCLE_DATA_DIR } else { './data' }), $repositoryRoot)
}

function Start-ManagedService {
    param([string]$Name, [string]$Executable, [string[]]$Arguments, [string]$Directory)
    $stdout = Join-Path $runtimeDirectory "$Name.stdout.log"
    $stderr = Join-Path $runtimeDirectory "$Name.stderr.log"
    $process = Start-Process -FilePath $Executable -ArgumentList $Arguments -WorkingDirectory $Directory -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    [pscustomobject]@{ Name = $Name; ProcessId = $process.Id; StartTime = $process.StartTime.ToUniversalTime().Ticks.ToString() }
}

function Wait-ServiceReady {
    param([string]$Url, [hashtable]$Headers, [object[]]$Entries)
    $deadline = [DateTime]::UtcNow.AddSeconds(90)
    while ([DateTime]::UtcNow -lt $deadline) {
        foreach ($entry in $Entries) {
            $process = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
            if (-not $process -or $process.StartTime.ToUniversalTime().Ticks.ToString() -ne $entry.StartTime) { throw "$($entry.Name) exited. Check .local/runtime/$($entry.Name).stderr.log." }
        }
        try {
            $response = Invoke-WebRequest -Uri $Url -Headers $Headers -TimeoutSec 2 -SkipHttpErrorCheck
            if ($response.StatusCode -eq 200) { return }
        } catch {}
        Start-Sleep -Milliseconds 300
    }
    throw "Timed out waiting for $Url. Check .local/runtime logs."
}
