# Run backend tests + lint and syntax-check the frontend modules
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location (Join-Path $root "backend")
.\.venv\Scripts\python -m pytest -q
.\.venv\Scripts\python -m ruff check app tests
Get-ChildItem (Join-Path $root "frontend\assets\js") -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
Write-Host "All checks passed."
