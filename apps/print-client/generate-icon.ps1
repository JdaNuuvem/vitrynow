# Gera Resources\icon.ico a partir do FAVICON do site (apps/web/public/vitry-mark.svg): fundo ameixa + "v" marfim/goiaba.
# O desenho vem de UI\VitryMark.cs (o mesmo código que desenha o logo dentro do app), compilado aqui em memória com Add-Type:
# nada de EXE novo (Smart App Control), mesmo truque do run-selftest.ps1.
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition (Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot "UI\VitryMark.cs"))

function New-IconFrame([int]$size) {
    # 16 px: cantos menos arredondados para o "v" não sumir na borda
    $radius = $(if ($size -le 16) { 0.12 } else { 0.22 })
    return [MeuCardapio.PrintClient.UI.VitryMark]::Render($size, $radius)
}

$outDir = Join-Path $PSScriptRoot "Resources"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$outPath = Join-Path $outDir "icon.ico"

# .ico multi-resolução manual: cada frame como PNG embutido (formato ICO moderno aceito pelo Windows).
$sizes = 16, 24, 32, 48, 64, 256
$pngBytesList = @()
foreach ($s in $sizes) {
    $bmp = New-IconFrame $s
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngBytesList += ,(@{ Size = $s; Bytes = $ms.ToArray() })
    $bmp.Dispose()
}

$fs = New-Object System.IO.FileStream $outPath, ([System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter $fs

# ICONDIR
$bw.Write([UInt16]0)        # reserved
$bw.Write([UInt16]1)        # type = icon
$bw.Write([UInt16]$pngBytesList.Count)

$headerSize = 6 + 16 * $pngBytesList.Count
$offset = $headerSize
foreach ($entry in $pngBytesList) {
    $s = $entry.Size
    $bw.Write([byte]($(if ($s -ge 256) { 0 } else { $s })))
    $bw.Write([byte]($(if ($s -ge 256) { 0 } else { $s })))
    $bw.Write([byte]0)      # color palette
    $bw.Write([byte]0)      # reserved
    $bw.Write([UInt16]1)    # color planes
    $bw.Write([UInt16]32)   # bits per pixel
    $bw.Write([UInt32]$entry.Bytes.Length)
    $bw.Write([UInt32]$offset)
    $offset += $entry.Bytes.Length
}
foreach ($entry in $pngBytesList) {
    $bw.Write($entry.Bytes)
}
$bw.Flush()
$bw.Close()
$fs.Close()

Write-Host "OK -> $outPath" -ForegroundColor Green
