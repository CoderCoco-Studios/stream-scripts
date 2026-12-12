# Copies the scripts and Firebot setup files that sit next to this file into Firebot's scripts folder.
# Only files recorded in a previous install's manifest are ever removed.
# Setup files are installed with their import questions answered, then opened in Firebot.
# FIREBOT_SCRIPTS_DIR overrides the target folder (for testing).
# FIREBOT_EXE overrides where Firebot is looked for; STREAM_SCRIPTS_NO_LAUNCH stops it being started.
# STREAM_SCRIPTS_<QUESTION ID> answers a setup question without asking; STREAM_SCRIPTS_NO_PROMPT
# accepts every suggested answer (see Get-Answer).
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

$utf8 = New-Object System.Text.UTF8Encoding($false)

# Replaces each token in every string of a parsed JSON value. Containers are changed in place.
function Expand-Tokens($node, $answers) {
    if ($node -is [string]) {
        foreach ($token in $answers.Keys) { $node = $node.Replace($token, $answers[$token]) }
        return $node
    }
    if ($node -is [System.Array]) {
        for ($i = 0; $i -lt $node.Count; $i++) { $node[$i] = Expand-Tokens $node[$i] $answers }
        return ,$node
    }
    if ($node -is [System.Management.Automation.PSCustomObject]) {
        foreach ($property in $node.PSObject.Properties) { $property.Value = Expand-Tokens $property.Value $answers }
    }
    return $node
}

# An environment variable, else the user's reply to a prompt that suggests the saved value, else
# the question's default, else empty. Enter accepts the suggestion and '-' gives an empty answer.
# @spec INST-008, INST-012, INST-013
function Get-Answer($question, $saved) {
    $variable = 'STREAM_SCRIPTS_' + ($question.id.ToUpperInvariant() -replace '-', '_')
    $fromEnvironment = [Environment]::GetEnvironmentVariable($variable)
    if ($fromEnvironment) { return $fromEnvironment }

    $suggestion = ''
    if ($saved.Contains($question.id)) { $suggestion = [string]$saved[$question.id] }
    elseif ($question.defaultAnswer) { $suggestion = [string]$question.defaultAnswer }
    elseif ($question.answer) { $suggestion = [string]$question.answer }
    if ($env:STREAM_SCRIPTS_NO_PROMPT) { return $suggestion }

    # Written with Write-Host: Read-Host's own prompt is not shown when input is redirected.
    Write-Host $question.question
    if ($question.helpText) { Write-Host $question.helpText }
    Write-Host "Suggested: [$suggestion]  (Enter keeps it, - clears it)"
    $reply = $null
    try { $reply = Read-Host 'Answer' }
    catch { return $suggestion }
    if ($null -eq $reply -or $reply -eq '') { return $suggestion }
    if ($reply -eq '-') { return '' }
    return $reply
}

# Writes the setup file with its questions answered and removed. A file without questions is copied.
# @spec INST-007, INST-008
function Install-Setup($file, $target, $saved) {
    $destination = Join-Path $target $file.Name
    $setup = [System.IO.File]::ReadAllText($file.FullName, $utf8) | ConvertFrom-Json
    $questions = @($setup.importQuestions | Where-Object { $_ })
    if ($questions.Count -eq 0) {
        Copy-Item -LiteralPath $file.FullName -Destination $destination -Force
        return
    }

    $answers = [ordered]@{}
    foreach ($question in $questions) {
        $answers[$question.replaceToken] = Get-Answer $question $saved
        $saved[$question.id] = $answers[$question.replaceToken]
    }
    $setup.importQuestions = @()
    $setup.components = Expand-Tokens $setup.components $answers
    [System.IO.File]::WriteAllText($destination, ($setup | ConvertTo-Json -Depth 100 -Compress), $utf8)
}

# @spec INST-010, INST-011
function Find-Firebot {
    if ($env:FIREBOT_EXE) {
        if (Test-Path -LiteralPath $env:FIREBOT_EXE -PathType Leaf) { return $env:FIREBOT_EXE }
        return $null
    }
    $install = Join-Path $env:LOCALAPPDATA 'Firebot'
    if (-not (Test-Path -LiteralPath $install)) { return $null }
    $found = Get-ChildItem -LiteralPath $install -Recurse -Depth 2 -File -Filter 'Firebot*.exe' -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -notmatch 'Update|Squirrel|Setup' } |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if ($found) { return $found.FullName }
    return $null
}

# @spec INST-002, INST-003, INST-004, INST-006, INST-009, INST-010, INST-011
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

    $settingsPath = Join-Path $target 'stream-scripts.settings.json'
    $saved = @{}
    if (Test-Path -LiteralPath $settingsPath) {
        try {
            $existing = [System.IO.File]::ReadAllText($settingsPath, $utf8).TrimStart([char]0xFEFF) | ConvertFrom-Json
            foreach ($property in $existing.PSObject.Properties) { $saved[$property.Name] = $property.Value }
        }
        catch { Write-Host "Ignoring unreadable $settingsPath" }
    }

    foreach ($file in $scripts) {
        Copy-Item -LiteralPath $file.FullName -Destination $target -Force
    }
    foreach ($file in $setups) {
        Install-Setup $file $target $saved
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
    if ($setups.Count -gt 0) {
        [System.IO.File]::WriteAllText($settingsPath, ($saved | ConvertTo-Json), $utf8)
    }
    Write-Host "Installed stream-scripts $version to $target"

    $firebot = $null
    if (-not $env:STREAM_SCRIPTS_NO_LAUNCH -and $setups.Count -gt 0) { $firebot = Find-Firebot }
    foreach ($setup in $setups) {
        $path = Join-Path $target $setup.Name
        if ($firebot) {
            try {
                Start-Process -FilePath $firebot -ArgumentList "`"$path`"" | Out-Null
                Write-Host "Opened Firebot on $($setup.Name). Click Import Setup there."
            }
            catch { Write-Host "Could not start Firebot: $($_.Exception.Message)" }
        }
        # Always printed: a Firebot that is still starting can miss the path it was given.
        Write-Host "Firebot setup to import (File > Firebot Setups): $path"
    }
}
catch {
    [Console]::Error.WriteLine("Install failed: $($_.Exception.Message)")
    exit 1
}
