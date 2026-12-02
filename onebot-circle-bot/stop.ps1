$ErrorActionPreference = 'Stop'
$statePath = Join-Path $PSScriptRoot '.local/management-process.json'
if (-not (Test-Path -LiteralPath $statePath)) {
    Write-Output 'Circle Bot is already stopped.'
    return
}

$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$server = Get-Process -Id $state.ProcessId -ErrorAction SilentlyContinue
if ($server -and $server.StartTime.ToUniversalTime().Ticks.ToString() -eq $state.StartTime) {
    $server | Stop-Process
    $server.WaitForExit()
    Write-Output "Circle Bot stopped. PID $($state.ProcessId)."
} else {
    Write-Output 'Circle Bot is already stopped.'
}
Remove-Item -LiteralPath $statePath
