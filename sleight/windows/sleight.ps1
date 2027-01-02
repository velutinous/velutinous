param([switch]$Quiet)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$web = Join-Path (Split-Path -Parent $here) 'web'
if (-not (Test-Path (Join-Path $web 'tracker\hand_landmarker.task'))) {
  Write-Host 'The hand tracker is missing. Use the packaged download, or run: node scripts/build.mjs'
  exit 1
}
Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 (Join-Path $here 'Sleight.cs'))
exit [Sleight]::Run($web, [bool]$Quiet)
