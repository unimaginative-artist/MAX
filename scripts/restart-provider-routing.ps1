param(
    [ValidateSet('Verify', 'Restart')][string]$Mode = 'Verify',
    [Parameter(Mandatory = $true)][int]$ExpectedListenerPid,
    [ValidateRange(5,60)][int]$ProbeTimeoutSec = 10
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath 'C:\Users\barry\Desktop\MAX').Path
if ($root -ne 'C:\Users\barry\Desktop\MAX') { throw 'Unexpected worker root' }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$receiptPath = Join-Path $root 'logs\provider-routing-restart.json'
$receipt = @{ status = 'preflight'; expectedPid = $ExpectedListenerPid; paidCalls = 0 }
try {
    if ($Mode -eq 'Restart') { Start-Sleep -Seconds 4 }
    $listener = Get-NetTCPConnection -LocalPort 3100 -State Listen | Select-Object -First 1
    if ($listener.OwningProcess -ne $ExpectedListenerPid) { throw 'Worker listener changed; restart refused' }
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId = $ExpectedListenerPid"
    if ($owner.CommandLine -notmatch 'start-max-api[.]mjs' -or -not (Test-Path -LiteralPath $owner.ExecutablePath)) {
        throw 'Unexpected worker command or executable'
    }
    $key = (Get-Content -LiteralPath (Join-Path $root '.max\api-key.txt') -Raw).Trim()
    $headers = @{ Authorization = "Bearer $key" }
    $state = Invoke-RestMethod 'http://127.0.0.1:3100/api/status' -Headers $headers -TimeoutSec $ProbeTimeoutSec
    $cluster = Invoke-RestMethod 'http://127.0.0.1:3100/api/swarm/status' -Headers $headers -TimeoutSec $ProbeTimeoutSec
    $health = Invoke-RestMethod 'http://127.0.0.1:3100/health' -TimeoutSec $ProbeTimeoutSec
    if ($state.cwd.Replace('\', '/') -ne 'C:/Users/barry/Desktop/MAX' -or $cluster.nodeId -ne 'machine_b' -or
        $cluster.role -ne 'worker' -or $cluster.running -ne 0 -or $state.agentLoop.busy -or
        $state.agents.activeCount -gt 0 -or $health.systems.memory.chatQueueDepth -gt 0) {
        throw 'Worker identity changed or work is active; restart refused'
    }
    if ($Mode -eq 'Verify') {
        @{ verified = $true; listenerPid = $ExpectedListenerPid; node = $owner.ExecutablePath } | ConvertTo-Json -Compress
        exit 0
    }
    Stop-Process -Id $ExpectedListenerPid -ErrorAction Stop
    Wait-Process -Id $ExpectedListenerPid -Timeout 15 -ErrorAction SilentlyContinue
    $started = Start-Process -FilePath $owner.ExecutablePath -ArgumentList @('start-max-api.mjs') -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $root "logs\provider-routing-$stamp.out.log") -RedirectStandardError (Join-Path $root "logs\provider-routing-$stamp.err.log")
    $receipt.startedPid = $started.Id
    $receipt.status = 'starting'
    $receipt | ConvertTo-Json | Set-Content -LiteralPath $receiptPath
    $deadline = (Get-Date).AddMinutes(4)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 3
        try {
            $live = Invoke-RestMethod 'http://127.0.0.1:3100/api/status' -Headers $headers -TimeoutSec 5
            if ($live.brain.routingPolicy.version -eq 'foreground-intensive-local-background-v1') {
                $receipt.status = 'deployed_verified'
                $receipt.finishedAt = (Get-Date).ToUniversalTime().ToString('o')
                $receipt | ConvertTo-Json | Set-Content -LiteralPath $receiptPath
                exit 0
            }
        } catch { }
    }
    throw 'Worker did not report the tested routing policy within four minutes; inspect provider-routing logs'
} catch {
    $receipt.status = 'failed'
    $receipt.error = $_.Exception.Message
    $receipt | ConvertTo-Json | Set-Content -LiteralPath $receiptPath
    throw
}
