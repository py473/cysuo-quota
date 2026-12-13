[CmdletBinding()]
param(
  [string]$Profile = 'desktop',
  [string]$Ref = 'main',
  [string]$Repo = $env:CYSUO_QUOTA_REPO,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$here = if ([string]::IsNullOrEmpty($MyInvocation.MyCommand.Path)) { (Get-Location).Path } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$localInstaller = Join-Path $here 'scripts\install.mjs'

function Invoke-Installer([string]$SourceRoot) {
  $installer = Join-Path $SourceRoot 'scripts\install.mjs'
  if (-not (Test-Path $installer)) {
    throw "install.mjs not found under $SourceRoot"
  }
  $nodeArgs = @($installer, '--profile', $Profile)
  if ($DryRun) { $nodeArgs += '--dry-run' }
  & node @nodeArgs
  if ($LASTEXITCODE -ne 0) { throw "install.mjs exited with $LASTEXITCODE" }
}

$explicitRepo = $PSBoundParameters.ContainsKey('Repo')

if (-not $explicitRepo -and (Test-Path $localInstaller)) {
  Write-Host "source: local checkout ($here)"
  Invoke-Installer $here
  return
}

if ([string]::IsNullOrWhiteSpace($Repo)) {
  throw 'Run this script inside a clone, or pass -Repo https://github.com/<user>/cysuo-quota'
}

if ($Repo -match 'YOUR-GITHUB-USER') {
  throw 'Replace YOUR-GITHUB-USER in package.json and README with your real GitHub account, then pass -Repo'
}

$base = $Repo.TrimEnd('/')
if ($base.EndsWith('.git')) { $base = $base.Substring(0, $base.Length - 4) }

$temp = Join-Path ([System.IO.Path]::GetTempPath()) ("cysuo-quota-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp -Force | Out-Null

try {
  $zip = Join-Path $temp 'source.zip'
  $url = "$base/archive/refs/heads/$Ref.zip"
  Write-Host "download: $url"
  Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $temp -Force
  $root = Get-ChildItem $temp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'scripts\install.mjs') } | Select-Object -First 1
  if ($null -eq $root) { throw 'scripts/install.mjs not found in the downloaded archive' }
  Invoke-Installer $root.FullName
}
finally {
  Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
}