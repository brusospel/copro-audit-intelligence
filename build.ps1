# Construit l'installeur Windows de Copro Audit Intelligence.
# Usage : powershell -ExecutionPolicy Bypass -File build.ps1
# Nouvelle version : changez "version" dans src-tauri\tauri.conf.json, puis lancez ce script.
$ErrorActionPreference = "Continue"
Set-Location (Split-Path -Parent $MyInvocation.MyCommand.Path)
if (-not (Test-Path "node_modules")) { npm install; if ($LASTEXITCODE -ne 0) { throw "Échec de npm install" } }
npm test
if ($LASTEXITCODE -ne 0) { throw "Des tests échouent : installeur non construit" }
npm run tauri build
if ($LASTEXITCODE -ne 0) { throw "Échec de la construction" }
$version = (Get-Content "src-tauri\tauri.conf.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
New-Item -ItemType Directory -Force "installeur" | Out-Null
Copy-Item "src-tauri\target\release\bundle\nsis\Copro Audit Intelligence_${version}_x64-setup.exe" "installeur\Copro-Audit-Installation-$version.exe" -Force -ErrorAction Stop
Write-Host "Installeur créé : installeur\Copro-Audit-Installation-$version.exe" -ForegroundColor Green
