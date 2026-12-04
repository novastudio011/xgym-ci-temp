# Upgrade over every released version, keeping data. Runs on the windows runner after the 1.4.0 -> final test. CI only.
$ErrorActionPreference = 'Continue'
$ws = $env:GITHUB_WORKSPACE; $old = Join-Path $ws 'old'; $fail = 0
function Ck($name, $ok) { if ($ok) { Write-Host "PASS $name" } else { Write-Host "FAIL $name"; $script:fail++ } }
function Info($m) { Write-Host "INFO $m" }
$docs = [Environment]::GetFolderPath('MyDocuments'); $env:XGYM_DOCS = $docs; $env:XGYM_NO_WA_AUTOSTART = '1'
$exe = Join-Path $env:LOCALAPPDATA 'Programs\X GYM\X GYM.exe'
$newSetup = Get-ChildItem "$ws\dist\X-GYM-Setup-*.exe" | Select-Object -First 1
$oldSetup = Get-ChildItem "$old\dist\X-GYM-Setup-*.exe" | Select-Object -First 1
$authPath = Join-Path $env:APPDATA 'xgym\auth.json'
function Kill-App { Stop-Process -Name 'X GYM' -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 4 }
function Reset-All {
  Kill-App
  $un = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs\X GYM') -Filter 'Uninstall*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($un) { Start-Process -FilePath $un.FullName -ArgumentList '/S' -Wait; Start-Sleep -Seconds 6 }
  Remove-Item (Join-Path $env:LOCALAPPDATA 'Programs\X GYM') -Recurse -Force -ErrorAction SilentlyContinue
  Get-ChildItem $docs -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'XGYM*' -or $_.Name -like 'X GYM*' } | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  Get-ChildItem $env:APPDATA -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'xgym*' -or $_.Name -like 'X GYM*' -or $_.Name -like 'X-GYM*' } | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
}
function Hash-Data {
  $skip = 'Cache|GPUCache|DawnCache|Network|blob_storage|Crashpad|Session Storage|shared_proto_db|Dictionaries'
  $dirs = @(); Get-ChildItem $docs -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'XGYM*' -or $_.Name -like 'X GYM*' } | ForEach-Object { $dirs += $_.FullName }
  $files = @(); foreach ($d in $dirs) { $files += Get-ChildItem $d -Recurse -File -ErrorAction SilentlyContinue }
  $files = $files | Where-Object { $_.FullName -notmatch $skip } | Sort-Object FullName
  ($files | ForEach-Object { $_.FullName.Substring($docs.Length) + ' ' + (Get-FileHash $_.FullName -Algorithm SHA256).Hash }) -join "`n"
}
function Run-App($sec) { $p = Start-Process -FilePath $exe -PassThru; Start-Sleep -Seconds $sec; $alive = -not $p.HasExited; Kill-App; return $alive }
function Fetch($label, $id, $size) {
  $f = Join-Path $ws "dl-$label.exe"
  $cdir = Join-Path $ws "chain-cache"; $cf = Join-Path $cdir "dl-$label.exe"
  if ((Test-Path $cf) -and ((Get-Item $cf).Length -eq $size)) { Copy-Item $cf $f -Force; Info "$label taken from the CI cache (saved from the earlier approved temporary download)" }
  else {
  try { Invoke-WebRequest -Uri "https://drive.usercontent.google.com/download?id=$id&export=download&confirm=t" -OutFile $f -UseBasicParsing -ErrorAction Stop } catch { Info ("download failed: " + $_.Exception.Message) }
  if ((Test-Path $f) -and ((Get-Item $f).Length -eq $size)) { New-Item -ItemType Directory -Force $cdir | Out-Null; Copy-Item $f $cf -Force }
  }
  $ok = (Test-Path $f) -and ((Get-Item $f).Length -eq $size)
  if ($ok) { Ck "$label installer available, size is exactly $size bytes" $true } else { Info "NOT TESTED: $label installer is not available in this run (no Drive link, no CI cache). This is NOT a pass." }
  if ($ok) { Info ("$label sha256 " + (Get-FileHash $f -Algorithm SHA256).Hash) }
  if ($ok) { return $f } else { return $null }
}
function Final-Checks($label, $snapOldPath) {
  Start-Process -FilePath $newSetup.FullName -ArgumentList '/S' -Wait
  Ck "[$label] final installed over it, exe present" (Test-Path $exe)
  Ck "[$label] installed exe file version is 1.7.1" ((Get-Item $exe).VersionInfo.FileVersion -like '1.7.1*')
  Ck "[$label] only one install folder (no side-by-side copy)" ((Get-ChildItem "$env:LOCALAPPDATA\Programs" -Directory | Where-Object { $_.Name -like '*GYM*' }).Count -eq 1)
}
$chainDefs = @(
  @{ label='1.5.0'; id='1DU7V_AQ1K0ro_FFolsJ7AfH-IkB9MDA0'; size=122889040; kind='chain' }
)
$only = $env:CHAIN_ONLY; if ($only) { $chainDefs = $chainDefs | Where-Object { $only.Split(',') -contains $_.label } }
foreach ($d in $chainDefs) {
  $L = $d.label; Write-Host "=============== $L ($($d.kind))"
  $f = Fetch $L $d.id $d.size; if (-not $f) { continue }
  Reset-All
  if ($d.kind -eq 'chain') {
    # realistic chain: 1.4.0 data (seeded with 1.4.0 code) -> this released version -> final
    Start-Process -FilePath $oldSetup.FullName -ArgumentList '/S' -Wait; Ck "[$L] base 1.4.0 installed" (Test-Path $exe)
    Set-Location $ws; node test/upgrade-test.js seed $old; Ck "[$L] sample data seeded with 1.4.0 code" ($LASTEXITCODE -eq 0)
    Ck "[$L] 1.4.0 runs on the sample data" (Run-App 15)
    node test/upgrade-test.js snap $old "$ws\snap-base-$L.json"; Ck "[$L] 1.4.0 data snapshot taken" ($LASTEXITCODE -eq 0)
    $authBase = $null; if (Test-Path $authPath) { $j = Get-Content $authPath -Raw | ConvertFrom-Json; $authBase = if ($j.users) { $j.users.admin.hash } else { $j.hash } }
    Start-Process -FilePath $f -ArgumentList '/S' -Wait; Ck "[$L] released $L installed over 1.4.0 (silent)" (Test-Path $exe)
    Info ("[$L] installed exe FileVersion=" + (Get-Item $exe).VersionInfo.FileVersion)
    Ck "[$L] released $L app runs on the data" (Run-App 20)
    Final-Checks $L "$ws\snap-base-$L.json"
    Ck "[$L] final app runs over the data" (Run-App 20)
    $logs = Get-ChildItem $env:APPDATA, $docs -Recurse -Include *.log, *.txt -ErrorAction SilentlyContinue | Where-Object { (Select-String -Path $_.FullName -Pattern 'start v1\.7\.1' -Quiet -ErrorAction SilentlyContinue) }
    Ck "[$L] the running app reports v1.7.1 in its own log" ($null -ne $logs)
    node test/upgrade-test.js snap $ws "$ws\snap-final-$L.json"; node test/upgrade-test.js cmp "$ws\snap-base-$L.json" "$ws\snap-final-$L.json"
    Ck "[$L] ALL data kept through $L and the final (members, subs, payments, shifts, expenses, attendance, plans, settings, archive)" ($LASTEXITCODE -eq 0)
    $aft = $null; if (Test-Path $authPath) { $j = Get-Content $authPath -Raw | ConvertFrom-Json; $aft = if ($j.users) { $j.users.admin.hash } else { $j.hash } }
    Ck "[$L] admin password hash unchanged" ($authBase -and ($authBase -eq $aft))
    Ck "[$L] second launch of final is clean" (Run-App 12)
    node test/upgrade-test.js snap $ws "$ws\snap-final2-$L.json"; node test/upgrade-test.js cmp "$ws\snap-base-$L.json" "$ws\snap-final2-$L.json"
    Ck "[$L] data still identical after the second launch" ($LASTEXITCODE -eq 0)
  } else {
    # old release: it creates its own data, the final must leave it byte-identical on install and open it
    Start-Process -FilePath $f -ArgumentList '/S' -Wait; Ck "[$L] released $L installed (silent)" (Test-Path $exe)
    Info ("[$L] installed exe FileVersion=" + (Get-Item $exe).VersionInfo.FileVersion)
    Ck "[$L] released $L app runs" (Run-App 20)
    $h0 = Hash-Data; Info ("[$L] data files made by $L : " + (($h0 -split "`n").Count))
    Ck "[$L] the old version wrote a data folder under Documents" ($h0.Length -gt 0)
    Final-Checks $L $null
    $h1 = Hash-Data
    Ck "[$L] installing the final left every data file byte-identical" ($h0 -eq $h1)
    Ck "[$L] final app runs over the old data" (Run-App 20)
    $logs = Get-ChildItem $env:APPDATA, $docs -Recurse -Include *.log, *.txt -ErrorAction SilentlyContinue | Where-Object { (Select-String -Path $_.FullName -Pattern 'start v1\.7\.1' -Quiet -ErrorAction SilentlyContinue) }
    Ck "[$L] the running app reports v1.7.1 in its own log" ($null -ne $logs)
    Set-Location $ws; node test/upgrade-test.js snap $ws "$ws\snap-final-$L.json"
    Ck "[$L] final opens the old database and reads it" ($LASTEXITCODE -eq 0)
  }
  Remove-Item $f -Force -ErrorAction SilentlyContinue
}
Reset-All
Write-Host "CHAIN RESULT: fail=$fail"
if ($fail -gt 0) { exit 1 }
