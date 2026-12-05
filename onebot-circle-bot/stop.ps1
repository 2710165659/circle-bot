$ErrorActionPreference = 'Stop'
$statePath = Join-Path $PSScriptRoot '.local/management-process.json'
if (-not (Test-Path -LiteralPath $statePath)) { return }

$processes = @(Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json)
foreach ($entry in $processes) {
    if (-not $entry.ProcessId -or -not $entry.StartTime) { continue }
    $process = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
    $matchesStart = $false
    if ($process) {
        try { $matchesStart = $process.StartTime.ToUniversalTime().Ticks.ToString() -eq $entry.StartTime } catch { $matchesStart = $false }
    }
    if ($matchesStart) {
        & taskkill.exe /PID $process.Id /T /F | Out-Null
    }
}

Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
