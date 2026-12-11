$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'scripts/runtime.ps1')
$running = @(Get-ManagedProcesses)
if ($running.Count -eq 0) { throw 'No managed services are running; stop was not executed.' }
Stop-ManagedProcesses -Entries $running
Write-Output 'Circle Bot and DSH stopped.'
