# Wallpaper Codex Engine - GPL-3.0-only - Modified 2026-12-30.
# Codex Prism - GPL-3.0-only. Manage only startup entries that invoke this profile's daemon.
param(
  [Parameter(Mandatory)][ValidateSet('Status','Install','Remove')][string]$Mode,
  [Parameter(Mandatory)][string]$DaemonVbs
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$name = 'CodexPrismDaemon'
$exe = Join-Path $env:SystemRoot 'System32\wscript.exe'
$arguments = '//B //NoLogo "' + $DaemonVbs + '"'
$runPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$command = '"' + $exe + '" ' + $arguments
$user = [Security.Principal.WindowsIdentity]::GetCurrent()
$result = @{ task='unknown'; state=''; run='unknown'; removed=@(); failed=@() }

function Test-PrismUser([string]$Account) {
  # Task Scheduler can return a short name, DOMAIN\name or SID.
  if (!$Account) { return $false }
  if ($Account -in $user.Name,$user.User.Value) { return $true }
  try {
    $sid = [Security.Principal.NTAccount]::new($Account).Translate([Security.Principal.SecurityIdentifier])
    return $sid.Value -eq $user.User.Value
  } catch { return $false }
}

function Get-PrismTask {
  try { $task = Get-ScheduledTask -TaskPath '\' -TaskName $name -ErrorAction Stop }
  catch {
    if ($_.FullyQualifiedErrorId -like 'CmdletizationQuery_NotFound*') { return 'missing' }
    throw
  }
  if (!$task) { return 'missing' }
  if (@($task.Actions).Count -ne 1 -or $task.Actions[0].Execute -ne $exe -or
      $task.Actions[0].Arguments -ne $arguments) { return 'foreign' }
  if (!(Test-PrismUser $task.Principal.UserId)) { return 'foreign' }
  $result.state = [string]$task.State
  if ($result.state -in 'Disabled','1') { return 'disabled' }
  if ($result.state -notin 'Running','Ready','Queued','2','3','4') { throw 'Unknown task state' }
  # A task with only a manual trigger must not displace a working sign-in entry.
  if ($Mode -ne 'Remove') {
    $logon = $task.Triggers | Where-Object {
      $_.CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger' -and $_.Enabled -and
        (!$_.UserId -or (Test-PrismUser $_.UserId))
    }
    if (!$logon) { throw 'No enabled logon trigger for this user' }
  }
  return 'owned'
}

function Get-PrismRun {
  try { $key = Get-Item -LiteralPath $runPath -ErrorAction Stop }
  catch [System.Management.Automation.ItemNotFoundException] { return 'missing' }
  try {
    $value = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    if ($null -eq $value) { return 'missing' }
    if ($value -is [string] -and $value -eq $command) { return 'owned' }
    return 'foreign'
  } finally { $key.Close() }
}

function Register-PrismTask {
  $action = New-ScheduledTaskAction -Execute $exe -Argument $arguments
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user.Name
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Days 0)
  # Do not overwrite a task created by another application between the checks.
  Register-ScheduledTask -TaskPath '\' -TaskName $name -Action $action -Trigger $trigger -Settings $settings -ErrorAction Stop | Out-Null
}

try {
  $result.task = Get-PrismTask
  if ($Mode -eq 'Install' -and $result.task -in 'missing','disabled') {
    try {
      if ($result.task -eq 'disabled') {
        Enable-ScheduledTask -TaskPath '\' -TaskName $name -ErrorAction Stop | Out-Null
      } else { Register-PrismTask }
    } catch {
      # Even a failed registration can have taken effect. Verify before using Run.
      $result.taskError = $_.FullyQualifiedErrorId
    }
    $result.task = 'unknown'
    $result.task = Get-PrismTask
    if ($result.task -in 'missing','disabled') { $result.failed += 'task' }
  } elseif ($Mode -eq 'Remove' -and $result.task -in 'owned','disabled') {
    Unregister-ScheduledTask -TaskPath '\' -TaskName $name -Confirm:$false -ErrorAction Stop
    $result.task = Get-PrismTask
    if ($result.task -ne 'missing') { throw 'Startup task still present' }
    $result.state = ''
    $result.removed += 'task'
  }
} catch {
  $result.failed += 'task'
  $result.taskError = $_.FullyQualifiedErrorId
}

try {
  $result.run = Get-PrismRun
  # Never remove the fallback until the primary task has been verified. Avoid
  # adding a second entry when access to the task scheduler is inconclusive.
  if ($result.run -eq 'owned' -and ($Mode -eq 'Remove' -or ($Mode -eq 'Install' -and $result.task -eq 'owned'))) {
    Remove-ItemProperty -LiteralPath $runPath -Name $name -ErrorAction Stop
    $result.run = Get-PrismRun
    if ($result.run -ne 'missing') { throw 'Startup value still present' }
    $result.removed += 'run'
  } elseif ($Mode -eq 'Install' -and $result.task -in 'missing','foreign' -and $result.run -eq 'missing') {
    if (!(Test-Path -LiteralPath $runPath)) { New-Item -Path $runPath -ErrorAction Stop | Out-Null }
    New-ItemProperty -LiteralPath $runPath -Name $name -Value $command -PropertyType String -ErrorAction Stop | Out-Null
    $result.run = Get-PrismRun
    if ($result.run -ne 'owned') { throw 'Startup value not registered' }
  }
} catch {
  $result.failed += 'run'
  $result.runError = $_.FullyQualifiedErrorId
}
$result | ConvertTo-Json -Compress
