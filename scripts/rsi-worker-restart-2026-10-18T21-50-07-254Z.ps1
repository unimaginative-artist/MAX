
$ErrorActionPreference = 'Stop'
Start-Sleep -Seconds 4
$root = (Resolve-Path -LiteralPath 'C:/Users/barry/Desktop/MAX').Path
if ($root.Replace([char]92,[char]47) -ne 'C:/Users/barry/Desktop/MAX') { throw 'Unexpected worker root' }
$listener = Get-NetTCPConnection -LocalPort 3100 -State Listen | Select-Object -First 1
if ($listener.OwningProcess -ne 32024) { throw 'Worker listener changed; restart refused' }
$owner = Get-CimInstance Win32_Process -Filter 'ProcessId = 32024'
if ($owner.CommandLine -notmatch 'start-max-api[.]mjs') { throw 'Unexpected worker command' }
$node = $owner.ExecutablePath
Stop-Process -Id 32024 -ErrorAction Stop
Wait-Process -Id 32024 -Timeout 15 -ErrorAction SilentlyContinue
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Path $logs -Force | Out-Null
Start-Process -FilePath $node -ArgumentList @('start-max-api.mjs') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logs 'rsi-signing-restart-2026-10-18T21-50-07-254Z.out.log') -RedirectStandardError (Join-Path $logs 'rsi-signing-restart-2026-10-18T21-50-07-254Z.err.log')
