# Copies the scripts and Firebot setup files that sit next to this file into Firebot's scripts folder.
# Only files recorded in a previous install's manifest are ever removed.
# Setup files are installed with their import questions answered, then opened in Firebot.
# Scripts Firebot must start itself are added to the profile's startup script files.
# FIREBOT_SCRIPTS_DIR overrides the target folder (for testing).
# STREAM_SCRIPTS_FIREBOT_RUNNING (1 or 0) overrides the check for a running Firebot (for testing).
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

# Writes the setup file with its questions answered and removed and its tag list taken out, and
# returns the tag definitions the file listed. A file with neither is copied.
# @spec INST-007, INST-008, INST-014
function Install-Setup($file, $target, $saved) {
    $destination = Join-Path $target $file.Name
    $setup = [System.IO.File]::ReadAllText($file.FullName, $utf8) | ConvertFrom-Json
    $questions = @($setup.importQuestions | Where-Object { $_ })
    $tags = $setup.streamScriptsSortTags
    if ($questions.Count -eq 0 -and -not $tags) {
        Copy-Item -LiteralPath $file.FullName -Destination $destination -Force
        return $null
    }

    if ($questions.Count -gt 0) {
        $answers = [ordered]@{}
        foreach ($question in $questions) {
            $answers[$question.replaceToken] = Get-Answer $question $saved
            $saved[$question.id] = $answers[$question.replaceToken]
        }
        $setup.importQuestions = @()
        $setup.components = Expand-Tokens $setup.components $answers
    }
    $setup.PSObject.Properties.Remove('streamScriptsSortTags')
    [System.IO.File]::WriteAllText($destination, ($setup | ConvertTo-Json -Depth 100 -Compress), $utf8)
    return $tags
}

function Test-FirebotRunning {
    if ($env:STREAM_SCRIPTS_FIREBOT_RUNNING) { return $env:STREAM_SCRIPTS_FIREBOT_RUNNING -eq '1' }
    return [bool](Get-Process -Name 'Firebot*' -ErrorAction SilentlyContinue)
}

# Adds tag definitions (a map of tag list name to { id, name } entries) that the profile's
# sort-tags.json does not have. Firebot rewrites that file while it runs, so it is left alone then,
# and a file that cannot be read is never overwritten.
# @spec INST-014, INST-015
function Merge-SortTags($profileDir, $wanted) {
    $path = Join-Path $profileDir 'sort-tags.json'
    if (Test-FirebotRunning) {
        Write-Host 'Firebot is running, so its tags were not added. Close Firebot and run the installer again to add them.'
        return
    }

    $current = [pscustomobject]@{}
    if (Test-Path -LiteralPath $path) {
        try { $current = [System.IO.File]::ReadAllText($path, $utf8).TrimStart([char]0xFEFF) | ConvertFrom-Json }
        catch {
            Write-Host "Could not read $path, so its tags were not added. Fix or delete it and run the installer again."
            return
        }
        if ($current -isnot [System.Management.Automation.PSCustomObject]) {
            Write-Host "Unexpected content in $path, so its tags were not added."
            return
        }
    }

    $changed = $false
    foreach ($list in $wanted.PSObject.Properties) {
        $existing = @()
        if ($current.PSObject.Properties[$list.Name]) { $existing = @($current.($list.Name) | Where-Object { $_ }) }
        foreach ($tag in @($list.Value)) {
            if (-not ($existing | Where-Object { $_.id -eq $tag.id })) {
                $existing += [pscustomobject]@{ id = $tag.id; name = $tag.name }
                $changed = $true
            }
        }
        if ($current.PSObject.Properties[$list.Name]) { $current.($list.Name) = $existing }
        else { $current | Add-Member -NotePropertyName $list.Name -NotePropertyValue $existing }
    }
    if ($changed) {
        [System.IO.File]::WriteAllText($path, ($current | ConvertTo-Json -Depth 10), $utf8)
        Write-Host "Added tags to $path"
    }
}

# Scripts Firebot has to start itself. Firebot lists them in the profile folder: Firebot 5.66 and
# earlier read startup-scripts-config.json, later versions read plugins.json (and move the older
# file's entries into it once). Both files get an entry with the same id.
$startupScripts = @(
    @{ File = 'leaderboard-service.js'; Id = '8f6e9af4-6aa0-4635-9ae6-d0481e1351e6'; Name = 'Leaderboard Service' }
)

# Reads one of those files: Ok is false when it exists but is not a JSON object, Text is $null when
# it does not exist, and Entries are the objects it holds.
function Read-StartupFile($path) {
    if (-not (Test-Path -LiteralPath $path)) { return @{ Ok = $true; Text = $null; Entries = @() } }
    try {
        $text = [System.IO.File]::ReadAllText($path, $utf8).TrimStart([char]0xFEFF)
        $data = $text | ConvertFrom-Json
    }
    catch { return @{ Ok = $false } }
    if ($data -isnot [System.Management.Automation.PSCustomObject]) { return @{ Ok = $false } }
    return @{ Ok = $true; Text = $text; Entries = @($data.PSObject.Properties | ForEach-Object { $_.Value }) }
}

# Puts an entry's text before the closing brace of the file's own text, so nothing else in it changes.
function Add-StartupEntry($text, $entry) {
    if ($null -eq $text) { return "{`n$entry`n}`n" }
    $close = $text.LastIndexOf('}')
    $head = $text.Substring(0, $close).TrimEnd()
    $separator = ','
    if ($head.EndsWith('{')) { $separator = '' }
    return $head + $separator + "`n" + $entry + "`n" + $text.Substring($close)
}

function Format-StartupEntry($script, $fields) {
    $lines = @()
    foreach ($field in $fields) { $lines += ('        "' + $field[0] + '": ' + $field[1]) }
    return ('    "' + $script.Id + '": {' + "`n" + ($lines -join ",`n") + "`n" + '    }')
}

# Registers each shipped script that Firebot has to start. Firebot keeps these files in memory and
# rewrites them, so they are left alone while it runs, and a file that cannot be read is never
# overwritten. Either way the install carries on and says how to add the script by hand.
# @spec INST-016, INST-017, INST-018
function Register-StartupScripts($profileDir, $shippedNames) {
    $wanted = @($startupScripts | Where-Object { $shippedNames -contains $_.File })
    if ($wanted.Count -eq 0) { return }
    $list = ($wanted | ForEach-Object { $_.File }) -join ', '
    $byHand = "In Firebot, add $list by hand: Settings > Scripts > Startup Scripts, or Plugins in later versions."

    if (Test-FirebotRunning) {
        Write-Host "Firebot is running, so $list was not registered as a startup script. Close Firebot and run the installer again. $byHand"
        return
    }

    $files = @(
        @{ Path = (Join-Path $profileDir 'startup-scripts-config.json'); Legacy = $true },
        @{ Path = (Join-Path $profileDir 'plugins.json'); Legacy = $false }
    )
    foreach ($file in $files) {
        $file.Read = Read-StartupFile $file.Path
        if (-not $file.Read.Ok) {
            Write-Host "Could not read $($file.Path), so $list was not registered as a startup script. $byHand"
            return
        }
        $file.Text = $file.Read.Text
    }

    $changed = $false
    foreach ($script in $wanted) {
        $present = $false
        foreach ($file in $files) {
            foreach ($entry in $file.Read.Entries) {
                if ($entry.id -eq $script.Id -or $entry.scriptName -eq $script.File -or $entry.fileName -eq $script.File) { $present = $true }
            }
        }
        if ($present) { continue }
        foreach ($file in $files) {
            if ($file.Legacy) {
                $fields = @(
                    @('id', "`"$($script.Id)`""), @('name', "`"$($script.Name)`""),
                    @('scriptName', "`"$($script.File)`""), @('parameters', '{}')
                )
            }
            else {
                $fields = @(
                    @('id', "`"$($script.Id)`""), @('fileName', "`"$($script.File)`""),
                    @('enabled', 'true'), @('legacyImport', 'true'), @('parameters', '{}')
                )
            }
            $file.Text = Add-StartupEntry $file.Text (Format-StartupEntry $script $fields)
        }
        $changed = $true
    }
    if (-not $changed) { return }

    $written = @()
    try {
        foreach ($file in $files) {
            $temporary = $file.Path + '.tmp'
            [System.IO.File]::WriteAllText($temporary, $file.Text, $utf8)
            Move-Item -LiteralPath $temporary -Destination $file.Path -Force
            $written += $file
        }
        Write-Host "Registered $list as a startup script. Restart Firebot to start it."
    }
    catch {
        $reason = $_.Exception.Message
        # Put back what was written, so that a later run can complete both files.
        $stuck = @()
        foreach ($file in $written) {
            try {
                if ($null -eq $file.Read.Text) { Remove-Item -LiteralPath $file.Path -Force }
                else { [System.IO.File]::WriteAllText($file.Path, $file.Read.Text, $utf8) }
            }
            catch { $stuck += "$($file.Path) ($($_.Exception.Message))" }
        }
        Write-Host "Could not write the startup script files: $reason $byHand"
        foreach ($item in $stuck) { Write-Host "Could not put back $item. Check that file: it now lists $list, and the installer will not add it again." }
    }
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

# @spec INST-002, INST-003, INST-004, INST-006, INST-009, INST-010, INST-011, INST-014, INST-015, INST-016, INST-017, INST-018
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
    $tags = @()
    foreach ($file in $setups) {
        $listed = Install-Setup $file $target $saved
        if ($listed) { $tags += $listed }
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
    foreach ($listed in $tags) { Merge-SortTags (Split-Path $target -Parent) $listed }
    Register-StartupScripts (Split-Path $target -Parent) $names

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
