param(
  [Parameter(Mandatory=$true)][string]$Version,
  [Parameter(Mandatory=$true)][string]$WindowsInstaller,
  [Parameter(Mandatory=$true)][string]$AndroidApk,
  [Parameter(Mandatory=$true)][string]$SshKey,
  [string]$Server = '178.62.50.124',
  [string]$Notes = 'BenchWork update',
  # Only for a deliberate public build: skips the check for Fly room and Labels.
  [switch]$WithoutPersonalModules
)
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^\d+\.\d+\.\d+$' -or $Server -notmatch '^\d+\.\d+\.\d+\.\d+$') { throw 'Use a release version and an IPv4 server address.' }

# The personal modules are only built in when .env.local has VITE_PERSONAL=1.
# A build without them would remove Fly room and Labels from every device
# that updates, so check both builds before anything is uploaded.
function Test-PersonalModules([byte[]]$Bytes) {
  $text = [System.Text.Encoding]::ASCII.GetString($Bytes)
  return $text.Contains('assets/flyroom-') -and $text.Contains('assets/labels-')
}
if (-not $WithoutPersonalModules) {
  $installer = (Resolve-Path -LiteralPath $WindowsInstaller).Path
  # The installer is compressed; the app it was made from sits three folders up.
  $windowsApp = Join-Path (Split-Path (Split-Path (Split-Path $installer))) 'benchwork.exe'
  if (-not (Test-Path -LiteralPath $windowsApp)) { throw "Cannot check the Windows build: use the installer from src-tauri	argeteleaseundle
sis, next to the benchwork.exe it was built from." }
  if ((Get-Item -LiteralPath $windowsApp).LastWriteTime -lt (Get-Item -LiteralPath $installer).LastWriteTime.AddMinutes(-30)) { throw "The benchwork.exe beside the installer is older than it, so the check would not be of this build. Build again." }
  if (-not (Test-PersonalModules ([System.IO.File]::ReadAllBytes($windowsApp)))) { throw 'The Windows build has no Fly room or Labels. Put VITE_PERSONAL=1 in .env.local and build again. Nothing was published.' }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $apk = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $AndroidApk).Path)
  try {
    $found = $false
    foreach ($entry in $apk.Entries | Where-Object { $_.FullName -like 'lib/arm64-v8a/*.so' }) {
      $memory = New-Object System.IO.MemoryStream
      $stream = $entry.Open()
      try { $stream.CopyTo($memory) } finally { $stream.Dispose() }
      if (Test-PersonalModules $memory.ToArray()) { $found = $true; break }
    }
  } finally { $apk.Dispose() }
  if (-not $found) { throw 'The Android build has no Fly room or Labels. Put VITE_PERSONAL=1 in .env.local and build the APK again. Nothing was published.' }
}
$publishAssets = @(
  @{ source = (Resolve-Path -LiteralPath $WindowsInstaller).Path; name = "BenchWork_${Version}_x64-setup.exe" },
  @{ source = (Resolve-Path -LiteralPath $AndroidApk).Path; name = "BenchWork_${Version}_arm64.apk" }
)
$publishOptions = @('-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-i',(Resolve-Path -LiteralPath $SshKey).Path)
& ssh @publishOptions "root@$Server" 'install -d -m 755 /var/lib/benchwork-relay/updates'
if ($LASTEXITCODE -ne 0) { throw 'Cannot open update directory on the server.' }
$manifestAssets = @()
foreach ($asset in $publishAssets) {
  $hash = (Get-FileHash -LiteralPath $asset.source -Algorithm SHA256).Hash.ToLowerInvariant()
  $size = (Get-Item -LiteralPath $asset.source).Length
  if ($size -gt 800MB) { throw 'Installer exceeds the update size limit.' }
  & scp @publishOptions $asset.source "root@${Server}:/var/lib/benchwork-relay/updates/$($asset.name).partial"
  if ($LASTEXITCODE -ne 0) { throw 'Installer upload failed; the live catalogue was kept.' }
  $remoteFile = "/var/lib/benchwork-relay/updates/$($asset.name)"
  & ssh @publishOptions "root@$Server" "echo '$hash  $remoteFile.partial' | sha256sum -c - && if [ -e $remoteFile ]; then echo '$hash  $remoteFile' | sha256sum -c - && rm -f $remoteFile.partial; else chmod 644 $remoteFile.partial && mv $remoteFile.partial $remoteFile; fi"
  if ($LASTEXITCODE -ne 0) { throw 'Remote checksum verification failed; the live catalogue was kept.' }
  $manifestAssets += @{ name=$asset.name; size=$size; digest="sha256:$hash"; browser_download_url="https://$Server/updates/$($asset.name)" }
}
$manifest = @{ tag_name="v$Version"; body=$Notes; draft=$false; prerelease=$false; assets=$manifestAssets }
$temporary = Join-Path ([System.IO.Path]::GetTempPath()) "benchwork-update-$([guid]::NewGuid().ToString('N')).json"
try {
  [System.IO.File]::WriteAllText($temporary, ($manifest | ConvertTo-Json -Depth 5), [System.Text.UTF8Encoding]::new($false))
  & scp @publishOptions $temporary "root@${Server}:/var/lib/benchwork-relay/updates/latest.json.partial"
  if ($LASTEXITCODE -ne 0) { throw 'Catalogue upload failed.' }
  & ssh @publishOptions "root@$Server" 'chmod 644 /var/lib/benchwork-relay/updates/latest.json.partial && mv /var/lib/benchwork-relay/updates/latest.json.partial /var/lib/benchwork-relay/updates/latest.json'
  if ($LASTEXITCODE -ne 0) { throw 'Could not activate the new update catalogue.' }
  # Keep only the newly published BenchWork installers so old APKs do not fill the droplet.
  & ssh @publishOptions "root@$Server" "find /var/lib/benchwork-relay/updates -maxdepth 1 -type f -name 'BenchWork_*' ! -name 'BenchWork_${Version}_*' -delete"
} finally { Remove-Item -LiteralPath $temporary -Force -ErrorAction SilentlyContinue }
Write-Output "Published BenchWork $Version for Windows and Android."
