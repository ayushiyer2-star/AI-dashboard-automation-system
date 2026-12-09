# Run the app locally (Windows PowerShell): backend API + frontend on http://localhost:8050
#   start.bat                         easiest: double-click it (opens the browser for you)
#   powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1 [-Open] [-Port 9000]
# Port 8050 is used unless another program holds it, then the next free one. If the app is
# already running, it is reused instead of starting a second copy.
param([int]$Port = 8050, [switch]$Open)
$ErrorActionPreference = "Continue"   # native tools' stderr must not abort the script; exit codes are checked instead
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$venvPy = Join-Path $backend ".venv\Scripts\python.exe"

function Write-Fail($msg) { Write-Host ""; Write-Host "  ERROR: $msg" -ForegroundColor Red; Write-Host ""; exit 1 }

function Find-Python {
    foreach ($cand in @(@("py", "-3"), @("python"))) {
        $exe = Get-Command $cand[0] -ErrorAction SilentlyContinue
        if (-not $exe) { continue }
        $out = & $cand[0] @($cand[1..9] | Where-Object { $_ }) -c "import sys; print(sys.version_info >= (3, 11))" 2>$null
        if ($LASTEXITCODE -eq 0 -and "$out".Trim() -eq "True") { return $cand }
    }
    return $null
}

function Test-App($u) {
    try {
        $r = Invoke-RestMethod "$u/api/v1/health" -TimeoutSec 2
        return ($r.app -eq "Dashboard Automation")
    } catch { return $false }
}

function Open-WhenReady($u) {
    # Open the browser as soon as the health check answers (up to ~90 s).
    Start-Job -ArgumentList $u -ScriptBlock {
        param($u)
        for ($i = 0; $i -lt 90; $i++) {
            $probe = $u -replace '//localhost:', '//127.0.0.1:'
            try { Invoke-WebRequest "$probe/api/v1/health" -UseBasicParsing -TimeoutSec 3 | Out-Null; Start-Process $u; return } catch { Start-Sleep 1 }
        }
    } | Out-Null
}

Set-Location $backend

# ---- 1. Python environment: create or repair backend\.venv ----
$healthy = $false
if (Test-Path $venvPy) {
    & $venvPy -c "import fastapi, uvicorn, sqlalchemy, anthropic" 2>$null
    $healthy = ($LASTEXITCODE -eq 0)
}
if (-not $healthy) {
    $py = Find-Python
    if (-not $py) { Write-Fail "Python 3.11 or newer was not found. Install it from https://www.python.org/downloads/ (tick 'Add python.exe to PATH'), then run start.bat again." }
    if (Test-Path ".venv") { Write-Host "Repairing backend\.venv ..."; Remove-Item -Recurse -Force ".venv" }
    Write-Host "First run: creating backend\.venv and installing dependencies (a few minutes)..."
    & $py[0] @($py[1..9] | Where-Object { $_ }) -m venv .venv
    if ($LASTEXITCODE -ne 0) { Write-Fail "Could not create the Python virtual environment." }
    & $venvPy -m pip install --disable-pip-version-check -q --upgrade pip
    & $venvPy -m pip install --disable-pip-version-check -r requirements-dev.txt
    if ($LASTEXITCODE -ne 0) { Remove-Item -Recurse -Force ".venv"; Write-Fail "Installing dependencies failed (see the messages above). Check your internet connection and try again." }
}

# ---- 2. Settings file ----
if (-not (Test-Path (Join-Path $root ".env"))) {
    Copy-Item (Join-Path $root ".env.example") (Join-Path $root ".env")
    Write-Host "Created .env from .env.example - add your ANTHROPIC_API_KEY to enable the Claude AI layer."
}

# ---- 3. Port: reuse a running copy of this app, else take the first free port ----
$taken = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.LocalPort })
for ($p = $Port; $p -lt $Port + 20; $p++) {
    if (Test-App "http://127.0.0.1:$p") {   # 127.0.0.1, not localhost: Windows tries IPv6 first and stalls the check
        Write-Host ""
        Write-Host "  Dashboard Automation is already running -> http://localhost:$p" -ForegroundColor Green
        Write-Host "  (Close its other window to stop it.)"
        Write-Host ""
        if ($Open) { Start-Process "http://localhost:$p" }
        exit 0
    }
    if ($taken -notcontains $p) { break }
    Write-Host "Port $p is in use by another program - trying $($p + 1)."
}
if ($taken -contains $p) { Write-Fail "No free port found between $Port and $($Port + 19)." }

$url = "http://localhost:$p"
Write-Host ""
Write-Host "  Dashboard Automation -> $url   (API docs: $url/api/v1/docs)" -ForegroundColor Green
Write-Host "  Keep this window open while you use the app. Close it or press Ctrl+C to stop."
Write-Host ""
if ($Open) { Open-WhenReady $url }

& $venvPy -m uvicorn app.main:app --reload --reload-dir app --host 127.0.0.1 --port $p
