# SIG-1219 probe: name what is busy. Every 2 s, any process using more than 40% of a
# core or reading/writing more than 5 MB/s, other than the test run's own, and for a
# svchost the services it hosts.
param([string]$out)
$own = '^(node|git|bash|bun|pnpm|typeperf|pwsh|powershell|conhost|Idle|_Total|vitest|tsc|rolldown)'
while ($true) {
  $t = (Get-Date).ToUniversalTime().ToString('o')
  $rows = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -notmatch $own -and ($_.PercentProcessorTime -gt 40 -or $_.IOReadBytesPersec -gt 5MB -or $_.IOWriteBytesPersec -gt 5MB) }
  foreach ($r in $rows) {
    $svc = ''
    if ($r.Name -like 'svchost*') { $svc = (Get-CimInstance Win32_Service -Filter "ProcessId=$($r.IDProcess)" | Select-Object -ExpandProperty Name) -join ',' }
    $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$($r.IDProcess)" -ErrorAction SilentlyContinue).CommandLine
    [pscustomobject]@{ t = $t; name = $r.Name; id = $r.IDProcess; cpu = $r.PercentProcessorTime; rd = $r.IOReadBytesPersec; wr = $r.IOWriteBytesPersec; svc = $svc; cmd = $cmd } | ConvertTo-Json -Compress | Out-File -Append -Encoding utf8 $out
  }
  Start-Sleep -Seconds 2
}
