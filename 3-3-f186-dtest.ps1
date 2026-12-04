# Extra install tests on the Windows runner (CI only): install to another drive, installer while app open, killed installer, reinstall after uninstall, Egypt timezone. Data must stay identical.
$ErrorActionPreference = 'Continue'
$ws = $env:GITHUB_WORKSPACE; $fail = 0
function Ck($name, $ok) { if ($ok) { Write-Host "PASS $name" } else { Write-Host "FAIL $name"; $script:fail++ } }
function Info($m) { Write-Host "INFO $m" }
$docs = [Environment]::GetFolderPath('MyDocuments'); $env:XGYM_DOCS = $docs; $env:XGYM_NO_WA_AUTOSTART = '1'
$setup = (Get-ChildItem "$ws\dist\X-GYM-Setup-*.exe" | Select-Object -First 1).FullName
$dirD = if (Test-Path 'D:\') { 'D:\XGYM-App' } else { 'C:\XGYM-App-alt' }; Info "install dir used: $dirD"
$exeD = Join-Path $dirD 'X GYM.exe'; $exeDefault = Join-Path $env:LOCALAPPDATA 'Programs\X GYM\X GYM.exe'
function Kill-App { Stop-Process -Name 'X GYM' -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 4 }
function Run-App($sec) { $p = Start-Process -FilePath $exeD -PassThru; Start-Sleep -Seconds $sec; $alive = -not $p.HasExited; Kill-App; return $alive }
function Clean-All {
  Kill-App
  Remove-Item $dirD -Recurse -Force -ErrorAction SilentlyContinue; Remove-Item (Join-Path $env:LOCALAPPDATA 'Programs\X GYM') -Recurse -Force -ErrorAction SilentlyContinue
  Get-ChildItem $docs -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'XGYM*' -or $_.Name -like 'X GYM*' } | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  Get-ChildItem $env:APPDATA -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'xgym*' -or $_.Name -like 'X GYM*' -or $_.Name -like 'X-GYM*' } | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
}
function Snap($out) { Set-Location $ws; node test/upgrade-test.js snap $ws $out | Out-Null; return $LASTEXITCODE }
function Same($a, $b) { node test/upgrade-test.js cmp $a $b | Out-Null; return ($LASTEXITCODE -eq 0) }
function Install-D { Start-Process -FilePath $setup -ArgumentList "/S /D=$dirD" -Wait }
Clean-All
Install-D
Ck 'final installs silently into the chosen folder (not C: AppData)' (Test-Path $exeD)
Ck 'no second copy in AppData\Programs' (-not (Test-Path $exeDefault))
Set-Location $ws; node test/upgrade-test.js seed $ws; Ck 'sample data seeded (current code, Documents\XGYM-Data)' ($LASTEXITCODE -eq 0)
Ck 'snapshot A taken' ((Snap "$ws\dsnap-a.json") -eq 0)
Ck 'app runs from the chosen folder on that data' (Run-App 15)
Ck 'snapshot B equals A after a normal run' ((Snap "$ws\dsnap-b.json") -eq 0 -and (Same "$ws\dsnap-a.json" "$ws\dsnap-b.json"))
# installer while the app is open
$p = Start-Process -FilePath $exeD -PassThru; Start-Sleep -Seconds 10
$i = Start-Process -FilePath $setup -ArgumentList "/S /D=$dirD" -PassThru; $done = $i.WaitForExit(150000)
Info "installer while app open: finished=$done exit=$(if ($done) { $i.ExitCode } else { 'timeout' })"
if (-not $done) { Stop-Process -Id $i.Id -Force -ErrorAction SilentlyContinue }
Kill-App
Ck 'data identical after installer ran while the app was open' ((Snap "$ws\dsnap-c.json") -eq 0 -and (Same "$ws\dsnap-a.json" "$ws\dsnap-c.json"))
if (-not (Test-Path $exeD) -or -not $done -or $i.ExitCode -ne 0) { Info 'repairing install after the open-app test'; Install-D }
Ck 'app still starts after that' (Run-App 12)
# installer killed in the middle
$k = Start-Process -FilePath $setup -ArgumentList "/S /D=$dirD" -PassThru; Start-Sleep -Milliseconds 1500; Stop-Process -Id $k.Id -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 5
Get-Process | Where-Object { $_.Name -like 'X-GYM-Setup*' -or $_.Name -like 'Un_A*' } | Stop-Process -Force -ErrorAction SilentlyContinue
Info ("after the killed installer, exe present = " + (Test-Path $exeD))
Ck 'data identical after the installer was killed mid-way' ((Snap "$ws\dsnap-d.json") -eq 0 -and (Same "$ws\dsnap-a.json" "$ws\dsnap-d.json"))
Install-D
Ck 'a fresh run of the installer afterwards completes and the exe is present' (Test-Path $exeD)
Ck 'app runs after the repair' (Run-App 15)
Ck 'data identical after the repair' ((Snap "$ws\dsnap-e.json") -eq 0 -and (Same "$ws\dsnap-a.json" "$ws\dsnap-e.json"))
# uninstall then reinstall
$un = Get-ChildItem $dirD -Filter 'Uninstall*.exe' | Select-Object -First 1
if ($un) { Start-Process -FilePath $un.FullName -ArgumentList '/S' -Wait; Start-Sleep -Seconds 8 }
Ck 'uninstall removed the program' (-not (Test-Path $exeD))
Ck 'uninstall kept the data folder' (Test-Path "$docs\XGYM-Data\xgym.db")
Install-D
Ck 'reinstall after uninstall: exe present' (Test-Path $exeD)
Ck 'reinstall: app runs and finds the old data' (Run-App 15)
Ck 'reinstall: data identical to the start' ((Snap "$ws\dsnap-f.json") -eq 0 -and (Same "$ws\dsnap-a.json" "$ws\dsnap-f.json"))
Clean-All
# Receipt fit on the real stylesheet: 80mm, A5, A4 (real Electron, screen render at paper width; NOT a physical printer)
Set-Location $ws
foreach ($pp in @(@('p80','302'),@('pa5','560'),@('pa4','900'))) {
  $env:PAPER = $pp[0]; $env:WW = $pp[1]; $env:XGYM_TEST_DIR = (Join-Path $env:RUNNER_TEMP ('rf-' + $pp[0]))
  $r = npx electron f186-rcptfit.js 2>&1 | Out-String
  $okr = ($r -match 'PASS receipt table') -and ($r -match 'PASS total row') -and ($r -notmatch '(?m)^FAIL')
  Info ("receipt " + $pp[0] + ": " + (($r -split "`n" | Where-Object { $_ -match '^(PASS|FAIL)' } | ForEach-Object { $_.Substring(0, [Math]::Min(60, $_.Length)) }) -join ' | '))
  Ck ("receipt fits and prints clean at " + $pp[0]) $okr
}
# Egypt time zone: shift and report logic under the client's real zone
tzutil /s "Egypt Standard Time"; Info ("time zone now: " + (tzutil /g))
Set-Location $ws
$want = 'test/store.test.js','test/f176-accounting.test.js','test/f180-ptclass.test.js','test/f175-owing.test.js','test/core.test.js','test/f169-frmath.test.js'
$have = @($want | Where-Object { Test-Path $_ }); $miss = @($want | Where-Object { -not (Test-Path $_) })
Info ("suite files present: " + ($have -join ' ') + " | missing (not run, NOT a pass): " + ($miss -join ' '))
$o = node --test $have 2>&1; $ec = $LASTEXITCODE
$o | Select-String -Pattern '^# (pass|fail)' | ForEach-Object { Write-Host $_.Line }
if ($ec -ne 0) { $o | Select-String -Pattern 'not ok|error:|expected|actual|failureType|\.test\.js' | Select-Object -First 40 | ForEach-Object { Write-Host ("  > " + $_.Line) } }
Ck 'unit suites pass under Egypt Standard Time' ($ec -eq 0)
tzutil /s "UTC"
Write-Host "DTEST RESULT: fail=$fail"
if ($fail -gt 0) { exit 1 }
