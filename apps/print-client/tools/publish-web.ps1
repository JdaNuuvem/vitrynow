# Publica o instalador no proprio app: o painel serve o arquivo em Impressoras > "Baixar para Windows"
# (/downloads/Vitry-Impressao-Setup.exe, fonte unica do link em apps/web/features/impressoras/printClientDownload.ts).
#   1) run-selftest.ps1 (o programa passa no autoteste)
#   2) tools\build-installer.ps1 (EXE, assinatura se houver certificado, instalador, varredura de identidade, SHA-256)
#   3) copia bin\Installer\Vitry-Impressao-Setup.exe para apps\web\public\downloads\ (nome fixo: o link nao muda)
# Depois: commite o .exe junto com a versao nova (AssemblyInfo.cs + installer.iss + CHANGELOG.md) e faca o deploy do web.
#   .\tools\publish-web.ps1                     (sem certificado o Windows avisa "editor desconhecido" ao instalar)
#   .\tools\publish-web.ps1 -RequireSignature   (falha se nao houver certificado; README, "Assinatura de codigo")
param(
    [string]$RoslynDir = "",
    [string]$Iscc = "",
    [switch]$RequireSignature
)
$ErrorActionPreference = "Stop"
$base = Split-Path -Parent $PSScriptRoot

& (Join-Path $base "run-selftest.ps1") -RoslynDir $RoslynDir
if ($LASTEXITCODE -ne 0) { throw "run-selftest.ps1 falhou ($LASTEXITCODE): nada foi publicado" }

& (Join-Path $PSScriptRoot "build-installer.ps1") -RoslynDir $RoslynDir -Iscc $Iscc -RequireSignature:$RequireSignature

$setup = Join-Path $base "bin\Installer\Vitry-Impressao-Setup.exe"
$dest = Join-Path (Split-Path -Parent $base) "web\public\downloads"
New-Item -ItemType Directory -Force $dest | Out-Null
$target = Join-Path $dest "Vitry-Impressao-Setup.exe"
Copy-Item $setup $target -Force

$version = (Get-Item $target).VersionInfo.FileVersion.Trim()
$hash = (Get-FileHash $target -Algorithm SHA256).Hash
Write-Host ""
Write-Host ("Publicado no web: apps\web\public\downloads\Vitry-Impressao-Setup.exe  versao " + $version + "  SHA256 " + $hash) -ForegroundColor Green
Write-Host "Proximo passo: commitar o .exe com a versao nova e fazer o deploy do web."
