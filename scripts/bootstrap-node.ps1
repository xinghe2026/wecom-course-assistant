# Downloads official portable Node.js LTS (win-x64) into ./runtime when no system Node.js exists.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $root 'runtime'
$cache = Join-Path $root '.cache\node-download'
New-Item -ItemType Directory -Force -Path $runtime, $cache | Out-Null

Write-Host '[Setup] Querying official Node.js LTS release index...'
$index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -UseBasicParsing
$entry = $index | Where-Object { $_.lts -and ($_.files -contains 'win-x64-zip') } | Select-Object -First 1
if (-not $entry) { throw 'No Node.js LTS win-x64 build found in the release index.' }

$version = $entry.version
$zipName = "node-$version-win-x64.zip"
$url = "https://nodejs.org/dist/$version/$zipName"
$zip = Join-Path $cache $zipName
Write-Host "[Setup] Downloading $url"
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing

$extract = Join-Path $cache 'extract'
if (Test-Path $extract) { Remove-Item -Recurse -Force $extract }
Expand-Archive -Path $zip -DestinationPath $extract -Force
$folder = Get-ChildItem $extract -Directory | Select-Object -First 1
if (-not $folder) { throw 'Downloaded archive did not contain a Node.js folder.' }

Copy-Item (Join-Path $folder.FullName 'node.exe') (Join-Path $runtime 'node.exe') -Force
foreach ($name in @('npm.cmd', 'npm', 'npx.cmd', 'npx', 'LICENSE')) {
  $source = Join-Path $folder.FullName $name
  if (Test-Path $source) {
    $targetName = if ($name -eq 'LICENSE') { 'NODE_LICENSE.txt' } else { $name }
    Copy-Item $source (Join-Path $runtime $targetName) -Force
  }
}
$npmSource = Join-Path $folder.FullName 'node_modules\npm'
$npmTarget = Join-Path $runtime 'node_modules\npm'
if (Test-Path $npmSource) {
  New-Item -ItemType Directory -Force -Path (Split-Path $npmTarget) | Out-Null
  Copy-Item $npmSource $npmTarget -Recurse -Force
}
Write-Host "[Setup] Portable Node.js $version is ready in $runtime"
