# Run the agent on Windows and restart it if it stops. Register as a logon task:
#   schtasks /Create /TN "freelance-agent" /SC ONLOGON /RL LIMITED /TR "powershell -WindowStyle Hidden -File C:\path\to\freelance-agent\deploy\windows-start.ps1"
# Requirements: Node 22.13+, Claude Code installed and logged in (`claude` works in a terminal).
# Note: a laptop that sleeps is not round-the-clock hosting. The worker resumes after wake.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..")
foreach ($name in "AGENT_DASHBOARD_TOKEN", "TELEGRAM_BOT_TOKEN", "AGENT_GITHUB_TOKEN") {
  if (-not (Get-Item "env:$name" -ErrorAction SilentlyContinue)) {
    $v = [Environment]::GetEnvironmentVariable($name, "User")
    if ($v) { Set-Item "env:$name" $v }
  }
}
while ($true) {
  node --no-warnings bin/agent.js run *>> data\agent.log
  Start-Sleep -Seconds 10
}
