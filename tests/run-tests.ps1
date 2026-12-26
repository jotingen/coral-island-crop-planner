# Runs the browser test pages in headless Microsoft Edge. No Node.js needed.
# Usage: powershell -ExecutionPolicy Bypass -File tests\run-tests.ps1
$ErrorActionPreference = 'Stop'
$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge not found.' }

$profileDir = Join-Path $env:TEMP 'coral-planner-test-profile'
$failed = $false
foreach ($page in 'tests.html', 'app-smoke.html') {
  $url = ([Uri](Join-Path $PSScriptRoot $page)).AbsoluteUri
  $outFile = Join-Path $env:TEMP "coral-planner-$page.txt"
  $proc = Start-Process -FilePath $edge -NoNewWindow -Wait -PassThru `
    -RedirectStandardOutput $outFile -RedirectStandardError "$outFile.err" `
    -ArgumentList '--headless=new', '--disable-gpu', '--no-first-run', "--user-data-dir=`"$profileDir`"",
                  '--allow-file-access-from-files', '--virtual-time-budget=10000', '--dump-dom', $url
  $dom = Get-Content $outFile -Raw
  $result = [regex]::Match($dom, '(?s)<pre id="out">(.*?)</pre>').Groups[1].Value.Trim()
  if (-not $result) { $result = 'FAIL no result (page did not finish)' }
  Write-Host "$page : $result"
  if ($result -notmatch '^PASS') { $failed = $true }
  Remove-Item $outFile, "$outFile.err" -ErrorAction SilentlyContinue
}
if ($failed) { exit 1 }
