# Run: powershell -File homecoder/test/setup.test.ps1
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../setup.ps1')
$script:failed = 0
function Check([string]$What, $Got, $Want) {
    if ($Got -ceq $Want) { Write-Host "ok   $What" } else { $script:failed++; Write-Host "FAIL $What`: got '$Got', wanted '$Want'" }
}
function Throws([scriptblock]$Do) { try { $null = & $Do; return $false } catch { return $true } }

# Sizes as machines report them, not as printed on the box.
Check '24 GB card'             (Select-Model 23.99 31.8).Model 'qwen3.8:27b'
Check '16 GB card'             (Select-Model 15.99 31.8).Model 'qwen3.5:9b'
Check '12 GB card context'     (Select-Model 11.99 15.8).Context 32768
Check '8 GB card'              (Select-Model 7.996 15.8).Model 'qwen3.5:9b'
Check '8 GB card context'      (Select-Model 7.996 15.8).Context 8192
Check '32 GB, small card'      (Select-Model 4 31.8).Model 'qwen3-coder:30b'
Check '32 GB, shared graphics' (Select-Model 0.5 27.4).Model 'qwen3-coder:30b'
Check '16 GB, shared graphics' (Select-Model 0.5 13.9).Model 'qwen3.5:4b'
Check '8 GB laptop'            (Select-Model 0 7.7).Model 'qwen3.5:2b'
Check '4 GB is refused'        (Throws { Select-Model 0 3.9 }) $true

Check 'Modelfile' (New-ModelfileText 'a:1b' 4096 "Be brief.`r`n") "FROM a:1b`nPARAMETER num_ctx 4096`nSYSTEM `"`"`"Be brief.`"`"`"`n"
Check 'triple quotes are refused' (Throws { New-ModelfileText 'a' 1 'x """ y' }) $true

foreach ($f in 'setup.ps1', 'setup.cmd', 'instructions.txt') {
    $bytes = [IO.File]::ReadAllBytes((Join-Path $PSScriptRoot "../$f"))
    Check "$f is ASCII" (@($bytes | Where-Object { $_ -gt 127 }).Count) 0
}
if ($script:failed) { Write-Host "$script:failed failed"; exit 1 }
Write-Host 'all passed'
