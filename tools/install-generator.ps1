# Installs the generator as a Windows scheduled task: it starts when you sign in to Windows
# and restarts if it stops. Run through npm:
#   npm run generator:install      npm run generator:uninstall
param([string]$Mode = "install")
$ErrorActionPreference = "Stop"

$TaskName = "MedLearn Generator"
$Root = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $env:LOCALAPPDATA "medlearn"
$Log = Join-Path $LogDir "generator.log"

if ($Mode -eq "uninstall") {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "generator removed"
  exit 0
}

$Node = (Get-Command node -ErrorAction Stop).Source
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  Write-Warning "Claude Code (claude) is not on PATH. Install it first, or set CLAUDE_BIN in .env.local."
}
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# A hidden PowerShell window runs node and appends its output to the log.
$Command = "& '$Node' '$Root\tools\generator.mjs' *>> '$Log'"
$Action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$Command`"" `
  -WorkingDirectory $Root
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings `
  -Description "Writes MedLearn lessons with Claude Code" | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "generator installed and running; log: $Log"
