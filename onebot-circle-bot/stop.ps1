$ErrorActionPreference = 'Stop'
$statePath = Join-Path $PSScriptRoot '.local/management-process.json'
if (-not (Test-Path -LiteralPath $statePath)) { return }

$processes = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
foreach ($entry in $processes) {
    $process = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
    if ($process -and $process.StartTime.ToUniversalTime().Ticks.ToString() -eq $entry.StartTime) {
        & taskkill.exe /PID $process.Id /T /F | Out-Null
        if ($LASTEXITCODE -ne 0 -and -not $process.HasExited) {
            throw "Unable to stop process $($process.Id)."
        }
    }
}

Remove-Item -LiteralPath $statePath
