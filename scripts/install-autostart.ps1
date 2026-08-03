# Creates a shortcut in the Windows Startup folder so FeedLedger runs at login.
# Idempotent: WScript.Shell always targets the same fixed filename
# (FeedLedger.lnk) and CreateShortcut/.Save() overwrite it in place, so running
# this twice updates one shortcut rather than creating a second one.
$root = Split-Path -Parent $PSScriptRoot
$startup = [Environment]::GetFolderPath('Startup')
$shortcut = Join-Path $startup 'FeedLedger.lnk'

$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($shortcut)
$link.TargetPath = Join-Path $root 'scripts\start-feedledger.bat'
$link.WorkingDirectory = $root
$link.WindowStyle = 7   # minimised
$link.Description = 'FeedLedger'
$link.Save()

Write-Host "FeedLedger will now start at login: $shortcut"
