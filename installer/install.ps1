# Copies the scripts and Firebot setup files that sit next to this file into Firebot's scripts folder.
# Only files recorded in a previous install's manifest are ever removed.
# FIREBOT_SCRIPTS_DIR overrides the target folder (for testing).
$ErrorActionPreference = 'Stop'

# @spec INST-001, INST-005, GEN-002
function Get-ScriptsDir {
    if ($env:FIREBOT_SCRIPTS_DIR) {
        return $env:FIREBOT_SCRIPTS_DIR
    }

    $root = Join-Path $env:APPDATA 'Firebot\v5'
    $settings = Join-Path $root 'global-settings.json'
    if (-not (Test-Path -LiteralPath $settings)) {
        throw "Firebot was not found (missing $settings). Install and run Firebot v5 first."
    }

    $profileName = (Get-Content -LiteralPath $settings -Raw -Encoding UTF8 | ConvertFrom-Json).profiles.loggedInProfile
    if (-not $profileName) {
        throw "No logged-in profile in $settings. Open Firebot once, then run this again."
    }

    return Join-Path $root "profiles\$profileName\scripts"
}

# @spec INST-002, INST-003, INST-004, INST-006
try {
    $target = Get-ScriptsDir
    $scripts = @(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.js' -File)
    if ($scripts.Count -eq 0) {
        throw 'The release contains no scripts.'
    }
    $setups = @(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.firebotsetup' -File)
    $files = $scripts + $setups
    $names = @($files | ForEach-Object { $_.Name })
    $version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'VERSION') -Raw).Trim()

    New-Item -ItemType Directory -Path $target -Force | Out-Null
    $manifestPath = Join-Path $target 'stream-scripts.manifest.json'
    $previous = @()
    if (Test-Path -LiteralPath $manifestPath) {
        $previous = @((Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json).files)
    }

    foreach ($file in $files) {
        Copy-Item -LiteralPath $file.FullName -Destination $target -Force
    }

    foreach ($old in $previous) {
        # Split-Path -Leaf keeps a hand-edited manifest from reaching outside the folder.
        if (-not $old -or $names -contains $old -or (Split-Path $old -Leaf) -ne $old) { continue }
        $path = Join-Path $target $old
        if (Test-Path -LiteralPath $path -PathType Leaf) {
            Remove-Item -LiteralPath $path -Force
            Write-Host "Removed $old"
        }
    }

    @{ version = $version; files = $names } | ConvertTo-Json | Set-Content -LiteralPath $manifestPath -Encoding UTF8
    Write-Host "Installed stream-scripts $version to $target"
    foreach ($setup in $setups) {
        Write-Host "Firebot setup to import (File > Firebot Setups): $(Join-Path $target $setup.Name)"
    }
}
catch {
    [Console]::Error.WriteLine("Install failed: $($_.Exception.Message)")
    exit 1
}
