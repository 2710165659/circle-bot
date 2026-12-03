$ErrorActionPreference = 'Stop'
$stateDirectory = Join-Path $PSScriptRoot '.local'
$statePath = Join-Path $stateDirectory 'management-process.json'

if (Test-Path -LiteralPath $statePath) {
    Write-Output 'Run .\stop.ps1 before starting Circle Bot again.'
    return
}

New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
$backend = Start-Process node -ArgumentList '--env-file-if-exists=.env --import tsx server/index.ts --dev' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
$frontend = Start-Process cmd.exe -ArgumentList '/d /c npm run dev' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru

$backend, $frontend | ForEach-Object {
    [pscustomobject]@{
        ProcessId = $_.Id
        StartTime = $_.StartTime.ToUniversalTime().Ticks.ToString()
    }
} | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding utf8

Write-Output 'Management console http://127.0.0.1:5173'
