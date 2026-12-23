# Pandich Lab on the phone: one-time Windows setup. Run in PowerShell as administrator:
#   powershell -ExecutionPolicy Bypass -File .\mobile\setup-windows.ps1            open the port for the home network
#   powershell -ExecutionPolicy Bypass -File .\mobile\setup-windows.ps1 -NoSleep   the same, and the PC does not sleep while plugged in
#   powershell -ExecutionPolicy Bypass -File .\mobile\setup-windows.ps1 -Remove    remove the rule
param([int]$Port = 3790, [switch]$NoSleep, [switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'Pandich Lab phone access'

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Write-Host 'Run PowerShell as administrator.' -ForegroundColor Red; exit 1 }

Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($Remove) { Write-Host 'Firewall rule removed.'; exit 0 }

# private networks only, and only devices of the same subnet
New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private -RemoteAddress LocalSubnet | Out-Null
Write-Host "Port $Port is open for the home (Private) network only." -ForegroundColor Green

Get-NetConnectionProfile | ForEach-Object {
  Write-Host ("Network '{0}' ({1}): {2}" -f $_.Name, $_.InterfaceAlias, $_.NetworkCategory)
  if ($_.NetworkCategory -eq 'Public') { Write-Host '  This is a Public network, the phone cannot connect. If it is your home network: Settings > Network & internet > its properties > Private network.' -ForegroundColor Yellow }
}

# "Cancel" in the Windows firewall window creates a blocking rule for the program, and it wins over the rule above
$blocked = Get-NetFirewallRule -Direction Inbound -Action Block -Enabled True -ErrorAction SilentlyContinue | Where-Object {
  $p = ($_ | Get-NetFirewallApplicationFilter).Program
  $p -and ($p -match '\\node\.exe$' -or $p -match '\\Pandich Lab\.exe$')
}
foreach ($r in $blocked) {
  $p = ($r | Get-NetFirewallApplicationFilter).Program
  Write-Host "A blocking rule was found: '$($r.DisplayName)' for $p. The phone cannot connect while it is on." -ForegroundColor Yellow
  if ((Read-Host 'Turn this rule off? (y/n)') -eq 'y') { $r | Disable-NetFirewallRule; Write-Host '  Turned off.' }
}

if ($NoSleep) { powercfg /change standby-timeout-ac 0; powercfg /change hibernate-timeout-ac 0; Write-Host 'The PC will not sleep while plugged in (the screen still turns off).' }
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -match '^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\.' } | ForEach-Object { Write-Host ("Address: http://{0}:{1}   ({2})" -f $_.IPAddress, $Port, $_.InterfaceAlias) }
