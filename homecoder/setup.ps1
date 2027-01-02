# Sets up "homecoder", a coding model that runs on this PC. Windows PowerShell 5.1 or newer.
# Keep this file ASCII: PowerShell 5.1 misreads other characters without a BOM.
param(
    [string]$Model,             # use this Ollama model instead of the automatic pick
    [string]$Name = 'homecoder',
    [int]$Context = 0,          # tokens of conversation the model can see
    [switch]$Plan,              # show what would happen, change nothing
    [switch]$Yes                # do not ask before installing or downloading
)
$ErrorActionPreference = 'Stop'
$Api = 'http://127.0.0.1:11434'

# GB is the larger download size on ollama.com on 2027-01-01.
function Select-Model([double]$GpuGB, [double]$RamGB) {
    # Thresholds sit below the label on the box: a 32 GB PC can report 27 to 31.8.
    if ($GpuGB -ge 22)  { return @{ Model = 'qwen3.8:27b';     GB = 19;  Context = 16384; Why = 'it fits in your graphics card' } }
    if ($GpuGB -ge 11)  { return @{ Model = 'qwen3.5:9b';      GB = 7.6; Context = 32768; Why = 'it fits in your graphics card' } }
    if ($GpuGB -ge 7.5) { return @{ Model = 'qwen3.5:9b';      GB = 7.6; Context = 8192;  Why = 'it about fills your graphics card' } }
    if ($RamGB -ge 27)  { return @{ Model = 'qwen3-coder:30b'; GB = 19;  Context = 16384; Why = 'you have plenty of memory, and only part of this model works on each word' } }
    if ($RamGB -ge 13)  { return @{ Model = 'qwen3.5:4b';      GB = 4;   Context = 8192;  Why = 'it runs without a large graphics card' } }
    if ($RamGB -ge 7)   { return @{ Model = 'qwen3.5:2b';      GB = 3.1; Context = 4096;  Why = 'it is small enough for this PC' } }
    throw "This PC has about $RamGB GB of memory. The smallest model offered here needs 8 GB."
}

function Get-GpuGB {
    $sizes = @(0)
    if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
        try {
            $sizes += @(& nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits |
                Where-Object { $_ -match '^\s*\d+\s*$' } | ForEach-Object { [double]$_ / 1024 })
        } catch { Write-Host 'nvidia-smi did not answer, so I am reading the card size from Windows.' }
    }
    # Win32_VideoController stops at 4 GB, so read the 64-bit value the driver writes.
    $key = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*'
    Get-ItemProperty $key -ErrorAction SilentlyContinue | ForEach-Object {
        $size = $_.'HardwareInformation.qwMemorySize'
        if ($size) { $sizes += [double]$size / 1GB }
    }
    return [math]::Round(($sizes | Measure-Object -Maximum).Maximum, 1)
}

function Get-RamGB {
    return [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
}

function Get-FreeGB {
    $folder = $env:OLLAMA_MODELS
    if (-not $folder) { $folder = $env:USERPROFILE }
    return [math]::Round((New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($folder))).AvailableFreeSpace / 1GB, 1)
}

function New-ModelfileText([string]$Base, [int]$Ctx, [string]$Instructions) {
    if ($Instructions.Contains('"""')) { throw 'instructions.txt cannot contain three double quotes in a row.' }
    return "FROM $Base`nPARAMETER num_ctx $Ctx`nSYSTEM `"`"`"$($Instructions.Trim())`"`"`"`n"
}

function Test-Server {
    try { $null = Invoke-RestMethod "$Api/api/version" -TimeoutSec 3; return $true } catch { return $false }
}

function Wait-Server([int]$Seconds) {
    for ($i = 0; $i -lt $Seconds; $i++) { if (Test-Server) { return $true }; Start-Sleep 1 }
    return $false
}

function Confirm-Step([string]$Question) {
    if ($Yes) { return }
    if ((Read-Host "$Question [y/N]") -notmatch '^\s*y(es)?\s*$') { throw 'Stopped. Nothing more was changed.' }
}

function Invoke-Ollama {
    & ollama @args
    if ($LASTEXITCODE -ne 0) { throw "ollama $($args[0]) failed (exit code $LASTEXITCODE)." }
}

function Test-Model([string]$Target) {
    $body = @{
        model = $Target; stream = $false; options = @{ num_predict = 400 }; think = $false
        messages = @(@{ role = 'user'; content = 'Write a Python function is_palindrome(s) that ignores case, spaces and punctuation.' })
    } | ConvertTo-Json -Depth 5
    $r = Invoke-RestMethod "$Api/api/chat" -Method Post -Body $body -ContentType 'application/json' -TimeoutSec 900
    if (-not $r.message.content) { throw 'The model loaded but gave an empty answer.' }
    $loaded = @((Invoke-RestMethod "$Api/api/ps").models) | Where-Object { $_.name -like "$Target*" } | Select-Object -First 1
    $gpu = 0
    if ($loaded -and $loaded.size) { $gpu = [math]::Round(100 * $loaded.size_vram / $loaded.size) }
    return @{ Text = $r.message.content; Speed = [math]::Round($r.eval_count / ($r.eval_duration / 1e9), 1); GpuPercent = $gpu }
}

function Invoke-Setup {
    if ($Name -notmatch '^[a-z0-9][a-z0-9._-]*$') { throw 'Use only lower-case letters, digits, dots, dashes and underscores in -Name.' }
    $instructions = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'instructions.txt'))
    $gpu = Get-GpuGB; $ram = Get-RamGB; $free = Get-FreeGB
    Write-Host "This PC: $ram GB memory, $gpu GB on the graphics card, $free GB free disk."

    if ($Model) { $pick = @{ Model = $Model; GB = 0; Context = 8192; Why = 'you chose it' } }
    else { $pick = Select-Model $gpu $ram }
    if ($Context -gt 0) { $pick.Context = $Context }
    $modelfile = New-ModelfileText $pick.Model $pick.Context $instructions
    Write-Host "Model:   $($pick.Model), because $($pick.Why)."
    if ($pick.GB) { Write-Host "Size:    up to $($pick.GB) GB to download once." }
    if ($Plan) { Write-Host "`n$modelfile"; return }

    # A window opened before Ollama was installed does not have it on the path.
    $env:Path += ";$env:LOCALAPPDATA\Programs\Ollama"
    $haveOllama = [bool](Get-Command ollama -ErrorAction SilentlyContinue)
    $need = $pick.GB + 2
    if (-not $haveOllama) { $need += 4 }
    if ($free -lt $need) { throw "This needs about $need GB of free disk and you have $free GB. Free some space, or pick a smaller model with -Model." }

    if (-not $haveOllama) {
        Confirm-Step 'Ollama, the free program that runs the model, is not installed. Install it from ollama.com?'
        Invoke-Expression (Invoke-RestMethod 'https://ollama.com/install.ps1')
        if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) { throw 'Ollama was installed but was not found where it normally goes. Restart the PC and run this again.' }
        $null = Wait-Server 20
    }
    if (-not (Test-Server)) {
        Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden
        if (-not (Wait-Server 30)) { throw 'Ollama did not start. Open the Ollama app from the Start menu, then run this again.' }
    }

    Confirm-Step "Download $($pick.Model) and create $Name`?"
    Invoke-Ollama pull $pick.Model
    $file = Join-Path ([IO.Path]::GetTempPath()) "$Name-$PID.Modelfile"
    try {
        [IO.File]::WriteAllText($file, $modelfile)   # UTF-8 without a BOM
        Invoke-Ollama create $Name -f $file
    } finally { Remove-Item $file -ErrorAction SilentlyContinue }

    Write-Host "`nAsking $Name a first question. The first answer is slow because the model is loading."
    $t = Test-Model $Name
    Write-Host "`n$($t.Text)`n"
    Write-Host "Speed: $($t.Speed) tokens a second, with $($t.GpuPercent)% of the model on the graphics card."
    if ($t.Speed -lt 5) { Write-Host 'That is slow. For a faster, weaker model, run: .\setup.cmd -Model qwen3.5:2b' }
    Write-Host "`nReady. To chat, online or offline, open a new PowerShell window and type:  ollama run $Name"
    if ($pick.Model -like 'qwen3.5*') { Write-Host "For quicker answers, skip its thinking step:  ollama run $Name --think=false" }
}

# Dot-sourcing (the tests do this) loads the functions and runs nothing.
if ($MyInvocation.InvocationName -ne '.') {
    try { Invoke-Setup } catch { Write-Host "`n$($_.Exception.Message)" -ForegroundColor Red; exit 1 }
}
