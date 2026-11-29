# Installs QueroCura Tasks from the .msix in this folder.
# Right-click this file > "Run with PowerShell" (it asks for administrator rights once,
# to trust the QueroCura signing certificate on this PC).

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$cer  = Join-Path $here 'QueroCura-Tasks.cer'
$msix = Get-ChildItem -Path $here -Filter '*.msix' | Select-Object -First 1

if (-not $msix) { throw 'No .msix file found next to this script.' }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Start-Process powershell -Verb RunAs -ArgumentList "-ExecutionPolicy Bypass -File `"$($MyInvocation.MyCommand.Path)`""
  exit
}

if (Test-Path $cer) {
  Write-Host 'Trusting the QueroCura signing certificate...'
  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null
}

Write-Host "Installing $($msix.Name)..."
Add-AppxPackage -Path $msix.FullName
Write-Host 'Done! Open "QueroCura Tasks" from the Start menu.'
Read-Host 'Press Enter to close'
