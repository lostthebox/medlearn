# Installs the generator as a Windows scheduled task: it starts when you sign in to Windows
# and restarts if it stops. Run through npm:
#   npm.cmd run generator:install      npm.cmd run generator:uninstall
# Running install again after "git pull" restarts the generator on the new code.
param([string]$Mode = "install")
$ErrorActionPreference = "Stop"

$TaskName = "MedLearn Generator"
$Root = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $env:LOCALAPPDATA "medlearn"
$Log = Join-Path $LogDir "generator.log"

# Stops the task and any generator still running, so an update never leaves two running.
function Stop-Generator {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match '[\\/]generator\.mjs' } |   # not install-generator.mjs
    ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName Terminate | Out-Null }
}

if ($Mode -eq "uninstall") {
  Stop-Generator
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "generator removed"
  exit 0
}

$Node = (Get-Command node -ErrorAction Stop).Source
# Find Claude Code now and give the task its full path, so the task works even when
# Claude Code's folder is not on the Windows PATH.
$Claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
if (-not $Claude) {
  $guess = Join-Path $HOME ".local\bin\claude.exe"
  if (Test-Path $guess) { $Claude = $guess }
}
if (-not $Claude) {
  Write-Host "Could not find Claude Code (claude.exe). Install it, then run this again." -ForegroundColor Red
  exit 1
}
Write-Host "using Claude Code at $Claude"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# A hidden PowerShell window runs node and appends its output to the log.
$Command = "`$env:CLAUDE_BIN='$Claude'; & '$Node' '$Root\tools\generator.mjs' *>> '$Log'"
$Action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$Command`"" `
  -WorkingDirectory $Root
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew

Stop-Generator
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings `
  -Description "Writes MedLearn lessons with Claude Code" | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "generator installed and running; log: $Log"
