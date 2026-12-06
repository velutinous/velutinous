# Run the agent on Windows and restart it if it stops. Register as a logon task:
#   schtasks /Create /TN "freelance-agent" /SC ONLOGON /RL LIMITED /TR "powershell -WindowStyle Hidden -File C:\path\to\freelance-agent\deploy\windows-start.ps1"
# Requirements: Node 22.13+, Claude Code installed and logged in (`claude` works in a terminal).
# Note: a laptop that sleeps is not round-the-clock hosting. The worker resumes after wake.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..")
if (-not $env:AGENT_DASHBOARD_TOKEN) { $env:AGENT_DASHBOARD_TOKEN = [Environment]::GetEnvironmentVariable("AGENT_DASHBOARD_TOKEN", "User") }
while ($true) {
  node --no-warnings bin/agent.js run *>> data\agent.log
  Start-Sleep -Seconds 10
}
