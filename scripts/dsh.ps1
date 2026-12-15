function Initialize-DshProfile {
    param([string]$ProfileName)
    $packageDirectory = Join-Path $repositoryRoot 'dsh-circle-bot'
    $manifest = Get-Content -LiteralPath (Join-Path $packageDirectory 'package.json') -Raw | ConvertFrom-Json
    $package = Join-Path $packageDirectory 'node_modules/@deepseek-ai/dsh/package.json'
    $version = if (Test-Path -LiteralPath $package) { (Get-Content -LiteralPath $package -Raw | ConvertFrom-Json).version }
    if ($version -ne $manifest.dependencies.'@deepseek-ai/dsh') {
        & npm.cmd ci --prefix $packageDirectory --no-audit --no-fund *> (Join-Path $runtimeDirectory 'install.log')
        if ($LASTEXITCODE -ne 0) { throw 'DSH installation failed. Check .local/runtime/install.log.' }
    }
    $profileTarget = Join-Path $env:DSH_HOME "profiles/$ProfileName"
    New-Item -ItemType Directory -Force -Path $profileTarget | Out-Null
    Copy-Item -Path (Join-Path $packageDirectory "$ProfileName/*") -Destination $profileTarget -Recurse -Force
    $plugins = Get-ChildItem -LiteralPath $packageDirectory -Directory -Filter 'dsh-plugin-*'
    & npm.cmd install --prefix $profileTarget --offline --save-prod --no-package-lock --no-audit --no-fund @($plugins.FullName) *> (Join-Path $runtimeDirectory 'profile.log')
    if ($LASTEXITCODE -ne 0) { throw 'Plugin installation failed. Check .local/runtime/profile.log.' }
    return Join-Path $packageDirectory 'node_modules/@deepseek-ai/dsh/lib/bin.js'
}
