# Med Learn: one-time laptop setup for Windows.
# Paste this line into PowerShell (not as administrator):
#   irm https://raw.githubusercontent.com/lostthebox/medlearn/main/tools/setup-windows.ps1 | iex
# Safe to run again: it skips whatever is already done.

$ErrorActionPreference = "Stop"
$Repo = "https://github.com/lostthebox/medlearn"
$Dir = Join-Path $HOME "Documents\medlearn"

function Step($t) { Write-Host ""; Write-Host "== $t" -ForegroundColor Cyan }
function Has($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
              [Environment]::GetEnvironmentVariable("Path", "User") + ";" +
              (Join-Path $HOME ".local\bin")
}

if (-not (Has "winget")) {
  Write-Host "winget (the Windows package installer) is missing. Install 'App Installer' from the Microsoft Store, then run this again." -ForegroundColor Red
  return
}

Step "1/6 Node.js"
if (Has "node") { Write-Host "already installed: $(node --version)" }
else {
  Write-Host "Installing. Windows may ask you to allow it: click Yes."
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  Refresh-Path
}

Step "2/6 Git"
if (Has "git") { Write-Host "already installed" }
else {
  Write-Host "Installing. Windows may ask you to allow it: click Yes."
  winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements
  Refresh-Path
}

Step "3/6 Claude Code"
Refresh-Path
if (Has "claude") { Write-Host "already installed" }
else {
  # Runs in its own PowerShell so the installer cannot close this window.
  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "irm https://claude.ai/install.ps1 | iex"
  Refresh-Path
}
foreach ($c in "node", "git", "claude") {
  if (-not (Has $c)) {
    Write-Host "$c is still not found. Close PowerShell, open it again, and paste the same line." -ForegroundColor Red
    return
  }
}

Step "4/6 Download Med Learn"
if (Test-Path (Join-Path $Dir ".git")) {
  Write-Host "already downloaded; getting the latest version"
  git -C $Dir pull --ff-only
} else {
  git clone $Repo $Dir
}
Set-Location $Dir
# npm.cmd, not npm: Windows blocks npm's PowerShell wrapper by default.
npm.cmd install --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Write-Host "npm install failed; send Claude the lines above." -ForegroundColor Red; return }

Step "5/6 Your Supabase login (stays on this laptop, never uploaded)"
$EnvFile = Join-Path $Dir ".env.local"
$text = if (Test-Path $EnvFile) { Get-Content $EnvFile -Raw } else { Get-Content (Join-Path $Dir ".env.local.example") -Raw }
if ($text -match "OWNER_PASSWORD=PASTE") {
  $email = Read-Host "Supabase login email"
  $secure = Read-Host "Supabase login password (typing stays hidden)" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  $pw = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  $text = $text -replace "(?m)^OWNER_EMAIL=.*$", ("OWNER_EMAIL=" + $email.Trim())
  $text = [regex]::Replace($text, "(?m)^OWNER_PASSWORD=.*$", { param($m) "OWNER_PASSWORD=" + $pw })
  [IO.File]::WriteAllText($EnvFile, $text)
  $pw = $null
  Write-Host "saved to .env.local"
} else {
  Write-Host "already filled in (edit with: notepad $EnvFile)"
}

Step "6/6 Sign in to Claude Code"
Write-Host "Claude Code will open now. Sign in with your Claude account (not an API key)."
Write-Host "When you see its prompt, type /exit and press Enter to come back here."
Read-Host "Press Enter to open Claude Code"
claude

Write-Host ""
Write-Host "Setup done." -ForegroundColor Green
Write-Host "Next: test the generator. In this window run:   npm.cmd run generator"
Write-Host "It should say 'generator ready'. Then add a topic on the site and watch this window."
Write-Host "When that works: Ctrl+C, then   npm.cmd run generator:install   to start it at every sign-in."
