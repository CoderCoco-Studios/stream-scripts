@echo off
rem Installs or updates the stream scripts from the latest GitHub release.
rem STREAM_SCRIPTS_ZIP overrides the download with a local zip (for testing).
rem @spec INST-005
setlocal

set "URL=https://github.com/CoderCoco-Studios/stream-scripts/releases/latest/download/stream-scripts.zip"
set "WORK=%TEMP%\stream-scripts-%RANDOM%%RANDOM%"
mkdir "%WORK%\files" || goto :fail

if defined STREAM_SCRIPTS_ZIP (
    copy /y "%STREAM_SCRIPTS_ZIP%" "%WORK%\release.zip" >nul || goto :fail
) else (
    curl.exe -fsSL -o "%WORK%\release.zip" "%URL%" || goto :fail
)

tar.exe -xf "%WORK%\release.zip" -C "%WORK%\files" || goto :fail
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%WORK%\files\install.ps1"
set "RESULT=%ERRORLEVEL%"
rmdir /s /q "%WORK%"
exit /b %RESULT%

:fail
echo Install failed: could not download or unpack the release. 1>&2
rmdir /s /q "%WORK%" 2>nul
exit /b 1
