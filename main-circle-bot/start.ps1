$ErrorActionPreference = 'Stop'
$stateDirectory = Join-Path $PSScriptRoot '.local'
$statePath = Join-Path $stateDirectory 'management-process.json'

if (Test-Path -LiteralPath $statePath) {
    & (Join-Path $PSScriptRoot 'stop.ps1')
}

New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
try {
    $backend = Start-Process node -ArgumentList '--env-file-if-exists=.env --import tsx server/index.ts --dev' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    $frontend = Start-Process cmd.exe -ArgumentList '/d /c npm run dev' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    @($backend, $frontend) | ForEach-Object {
        [pscustomobject]@{ ProcessId = $_.Id; StartTime = $_.StartTime.ToUniversalTime().Ticks.ToString() }
    } | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding utf8
} catch {
    & (Join-Path $PSScriptRoot 'stop.ps1')
    throw
}

Write-Output 'Management console http://127.0.0.1:5173'
