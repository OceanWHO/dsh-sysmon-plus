<#
dsh-sysmon-plus one-command installer for Windows (PowerShell 5.1+).

What it does
  1. LibreHardwareMonitor (LHM)
       - reuses a healthy LHM web server at http://127.0.0.1:<Port>/data.json
       - otherwise reuses an existing install (scheduled task, process, common paths)
       - otherwise downloads the official LHM v0.9.6 zip from GitHub, verifies SHA-256,
         extracts it to %LOCALAPPDATA%\Programs\LibreHardwareMonitor and writes its config:
           127.0.0.1:<Port>, authentication off, web server on, start minimized
       - registers the AtLogOn scheduled task "LibreHardwareMonitor" (highest privileges) and starts it
  2. dsh-sysmon-plus plugin
       - installs / upgrades it into the current DSH profile through the running DSH CLI
         (DSH_NODE_EXECUTABLE + DSH_INSTALL_DIR/lib/desktop-cli.js) or the dsh command on PATH.

Typical usage
  irm https://raw.githubusercontent.com/OceanWHO/dsh-sysmon-plus/main/install.ps1 | iex

After cloning the repository (script uses the local clone as the plugin source)
  powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1

Useful switches
  -SkipLhm            do not touch LibreHardwareMonitor (plugin only)
  -SkipPlugin         do not install the plugin (LHM only)
  -DshProfile web     target another DSH profile (default: $env:DSH_PROFILE, else desktop)
  -LhmDir <dir>       override the LHM install directory
  -LhmZip <file>      use an already downloaded LibreHardwareMonitor.zip
  -Port 8085          LHM web server port (default 8085)
  -NoAutostart        do not register the AtLogOn scheduled task
  -NoStart            do not start LHM (useful for offline/testing)
  -NoElevate          never self-elevate (advanced / testing)
  -DryRun             only print what would be done

Self-elevation: creating the highest-privilege scheduled task needs an Administrator token.
If the current shell is not elevated the script relaunches itself via UAC (one prompt).
If UAC is cancelled, run the same command again or use -SkipLhm after installing LHM yourself.

Repository
  https://github.com/OceanWHO/dsh-sysmon-plus
#>

[CmdletBinding()]
param(
  [string]$Repo = '',
  [string]$DshProfile = '',
  [int]$Port = 8085,
  [string]$LhmVersion = '0.9.6',
  [string]$LhmDir = '',
  [string]$LhmZip = '',
  [string]$PluginSource = '',
  [switch]$SkipLhm,
  [switch]$SkipPlugin,
  [switch]$NoAutostart,
  [switch]$NoStart,
  [switch]$NoElevate,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$DefaultRepo = 'https://github.com/OceanWHO/dsh-sysmon-plus'
$LhmTaskName = 'LibreHardwareMonitor'

if (-not $Repo) {
  if ($env:DSH_SYSMON_REPO) { $Repo = $env:DSH_SYSMON_REPO } else { $Repo = $DefaultRepo }
}
if (-not $DshProfile) {
  if ($env:DSH_PROFILE) { $DshProfile = $env:DSH_PROFILE } else { $DshProfile = 'desktop' }
}

function Write-Step([string]$msg) { Write-Host ('[dsh-sysmon-plus] ' + $msg) -ForegroundColor Cyan }
function Write-Ok([string]$msg) { Write-Host ('  OK   ' + $msg) -ForegroundColor Green }
function Write-WarnMsg([string]$msg) { Write-Host ('  WARN ' + $msg) -ForegroundColor Yellow }

function Test-IsAdmin {
  try {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    return (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  } catch { return $false }
}

function Test-LhmWeb([int]$p) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $p + '/data.json') -TimeoutSec 3
    return ($r.StatusCode -eq 200 -and $r.Content -match 'Children')
  } catch { return $false }
}

function Get-LhmTask {
  try { return Get-ScheduledTask -TaskName $LhmTaskName -ErrorAction Stop } catch { return $null }
}

function Find-LhmDir {
  param([string]$Preferred)
  $cands = @()
  if ($Preferred) { $cands += $Preferred }
  $t = Get-LhmTask
  if ($t -and $t.Actions -and $t.Actions.Count -gt 0 -and $t.Actions[0].Execute) {
    $cands += (Split-Path -Parent ($t.Actions[0].Execute -replace '"', ''))
  }
  try {
    $p = Get-Process -Name 'LibreHardwareMonitor' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($p -and $p.Path) { $cands += (Split-Path -Parent $p.Path) }
  } catch { }
  $cands += @(
    (Join-Path $env:LOCALAPPDATA 'Programs\LibreHardwareMonitor'),
    (Join-Path $env:LOCALAPPDATA 'LibreHardwareMonitor'),
    'D:\Tools\LibreHardwareMonitor',
    'C:\Tools\LibreHardwareMonitor',
    (Join-Path $env:ProgramFiles 'LibreHardwareMonitor'),
    (Join-Path ${env:ProgramFiles(x86)} 'LibreHardwareMonitor')
  )
  foreach ($d in $cands) {
    if ($d -and (Test-Path -LiteralPath (Join-Path $d 'LibreHardwareMonitor.exe'))) { return (Resolve-Path -LiteralPath $d).Path }
  }
  return $null
}

function Write-LhmConfig {
  param([string]$Dir, [int]$ListenPort)
  $cfg = Join-Path $Dir 'LibreHardwareMonitor.config'
  $xml = @"
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <appSettings>
    <add key="runWebServerMenuItem" value="true" />
    <add key="listenerIp" value="127.0.0.1" />
    <add key="listenerPort" value="$ListenPort" />
    <add key="authenticationEnabled" value="false" />
    <add key="startMinMenuItem" value="true" />
    <add key="minTrayMenuItem" value="true" />
    <add key="minCloseMenuItem" value="true" />
    <add key="theme" value="auto" />
    <add key="mainForm.Width" value="470" />
    <add key="mainForm.Height" value="640" />
  </appSettings>
</configuration>
"@
  $old = $null
  if (Test-Path -LiteralPath $cfg) { $old = [System.IO.File]::ReadAllText($cfg) }
  if ($old -and (($old -replace "`r`n", "`n").Trim() -ceq ($xml -replace "`r`n", "`n").Trim())) { return $false }
  [System.IO.File]::WriteAllText($cfg, $xml, (New-Object System.Text.UTF8Encoding($false)))
  return $true
}

function Test-LhmConfigGood {
  param([string]$Dir, [int]$ListenPort)
  $cfg = Join-Path $Dir 'LibreHardwareMonitor.config'
  if (-not (Test-Path -LiteralPath $cfg)) { return $false }
  $t = [System.IO.File]::ReadAllText($cfg)
  $pats = @(
    'runWebServerMenuItem"\s+value="true"',
    'listenerIp"\s+value="127\.0\.0\.1"',
    ('listenerPort"\s+value="' + $ListenPort + '"'),
    'authenticationEnabled"\s+value="false"',
    'startMinMenuItem"\s+value="true"',
    'minTrayMenuItem"\s+value="true"',
    'minCloseMenuItem"\s+value="true"'
  )
  foreach ($pat in $pats) { if ($t -notmatch $pat) { return $false } }
  return $true
}

function Register-LhmTask {
  param([string]$Dir)
  $exe = Join-Path $Dir 'LibreHardwareMonitor.exe'
  $action = New-ScheduledTaskAction -Execute $exe -WorkingDirectory $Dir
  $trigger = New-ScheduledTaskTrigger -AtLogOn
  $principal = New-ScheduledTaskPrincipal -UserId ($env:USERDOMAIN + '\' + $env:USERNAME) -LogonType Interactive -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName $LhmTaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
}

function Invoke-DshPluginAdd {
  param([string]$Spec, [string]$ProfileName)

  $node = $env:DSH_NODE_EXECUTABLE
  $installDir = $env:DSH_INSTALL_DIR
  if (-not ($node -and $installDir)) {
    foreach ($guess in @(
      @{ exe = (Join-Path $env:LOCALAPPDATA 'Programs\DSH NEXT\DSH NEXT.exe'); dir = (Join-Path $env:LOCALAPPDATA 'Programs\DSH NEXT\resources\app.asar') },
      @{ exe = 'D:\DSH\DSH Desktop\DSH NEXT.exe'; dir = 'D:\DSH\DSH Desktop\resources\app.asar' }
    )) {
      if (Test-Path -LiteralPath $guess.exe) { $node = $guess.exe; $installDir = $guess.dir; break }
    }
  }

  if ($node -and $installDir) {
    foreach ($rel in @('lib\desktop-cli.js', 'lib\cli.js')) {
      $cli = Join-Path $installDir $rel
      # Inside app.asar Windows PowerShell's Test-Path cannot see the file; Electron's asar-aware fs can.
      if ($installDir -notmatch '\.asar$' -and -not (Test-Path -LiteralPath $cli)) { continue }
      Write-Step ('Running DSH CLI: ' + $node + ' "' + $cli + '" plugin --profile ' + $ProfileName + ' add "' + $Spec + '"')
      $psi = New-Object System.Diagnostics.ProcessStartInfo
      $psi.FileName = $node
      $psi.Arguments = '"' + $cli + '" plugin --profile ' + $ProfileName + ' add "' + $Spec + '"'
      $psi.UseShellExecute = $false
      $psi.CreateNoWindow = $true
      $psi.RedirectStandardOutput = $true
      $psi.RedirectStandardError = $true
      $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
      $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
      $psi.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
      $proc = [System.Diagnostics.Process]::Start($psi)
      $readErr = $proc.StandardError.ReadToEndAsync()
      $out = $proc.StandardOutput.ReadToEnd()
      $err = $readErr.Result
      $proc.WaitForExit()
      if ($out) { Write-Host $out }
      if ($err) { Write-Host $err }
      if ($proc.ExitCode -ne 0) { throw ('DSH CLI failed with exit code ' + $proc.ExitCode) }
      return
    }
  }

  $cmd = Get-Command dsh -ErrorAction SilentlyContinue
  if ($cmd) {
    Write-Step ('Running: ' + $cmd.Source + ' plugin --profile ' + $ProfileName + ' add ' + $Spec)
    & $cmd.Source plugin --profile $ProfileName add $Spec
    if ($LASTEXITCODE -ne 0) { throw ('dsh plugin add failed with exit code ' + $LASTEXITCODE) }
    return
  }

  throw 'DSH CLI was not found. Run this installer inside a DSH session/terminal (DSH_NODE_EXECUTABLE and DSH_INSTALL_DIR are set there), or add the plugin manually: dsh plugin --profile <profile> add <spec>.'
}

# ---------------------------------------------------------------------------
# Resolve what to install for the plugin
# ---------------------------------------------------------------------------
$pluginSpecFinal = ''
if (-not $SkipPlugin) {
  if ($PluginSource) {
    $pluginSpecFinal = $PluginSource
  } elseif ($PSScriptRoot -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'package.json')) -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'client.js'))) {
    # Running from a git clone: install the local checkout directly.
    $pluginSpecFinal = 'file:' + ($PSScriptRoot -replace '\\', '/')
  } else {
    $r = $Repo.TrimEnd('/')
    if ($r -match '^git\+' -or $r -match '\.tgz$') { $pluginSpecFinal = $r }
    elseif ($r -match '\.git$') { $pluginSpecFinal = 'git+' + $r }
    else { $pluginSpecFinal = 'git+' + $r + '.git' }
  }
}

$isAdmin = Test-IsAdmin
$lhmWeb = $false
if (-not $SkipLhm) { $lhmWeb = Test-LhmWeb $Port }
$lhmDirFound = $null
if (-not $SkipLhm) {
  if ($LhmDir) { if (Test-Path -LiteralPath (Join-Path $LhmDir 'LibreHardwareMonitor.exe')) { $lhmDirFound = (Resolve-Path -LiteralPath $LhmDir).Path } }
  else { $lhmDirFound = Find-LhmDir $LhmDir }
}
$lhmTask = Get-LhmTask
$lhmTaskOk = ($null -ne $lhmTask -and $lhmTask.State -ne 'Disabled')
$lhmConfigOk = $true
if (-not $SkipLhm -and $lhmDirFound) { $lhmConfigOk = Test-LhmConfigGood -Dir $lhmDirFound -ListenPort $Port }
$lhmTaskPointsHere = $false
if ($lhmTaskOk -and $lhmDirFound -and $lhmTask.Actions -and $lhmTask.Actions.Count -gt 0) {
  $lhmTaskPointsHere = (($lhmTask.Actions[0].Execute -replace '"', '') -ieq (Join-Path $lhmDirFound 'LibreHardwareMonitor.exe'))
}
$lhmTrayCfgState = if ($SkipLhm) { 'skipped' } elseif ($lhmConfigOk) { 'OK (StartMin + MinTray + MinClose)' } else { 'needs update' }

Write-Host ''
Write-Host '== dsh-sysmon-plus installer ==' -ForegroundColor Cyan
Write-Host ('  profile        : ' + $DshProfile)
Write-Host ('  LHM port       : ' + $Port)
Write-Host ('  LHM web now    : ' + $(if ($lhmWeb) { 'OK' } else { 'not available' }))
Write-Host ('  LHM dir found  : ' + $(if ($lhmDirFound) { $lhmDirFound } else { '(none)' }))
Write-Host ('  LHM autostart  : ' + $(if ($lhmTaskOk) { 'scheduled task present' } else { 'missing/disabled' }))
Write-Host ('  LHM tray cfg   : ' + $lhmTrayCfgState)
Write-Host ('  administrator  : ' + $isAdmin)
Write-Host ('  plugin spec    : ' + $pluginSpecFinal)
Write-Host ''

if ($DryRun) {
  if (-not $SkipLhm) {
    if ($lhmWeb) { Write-Host '[DryRun] LHM is healthy - would still verify/apply autostart + tray config.' }
    else {
      if (-not $lhmDirFound) { Write-Host ('[DryRun] would download/extract LibreHardwareMonitor v' + $LhmVersion + ' to ' + $(if ($LhmDir) { $LhmDir } else { (Join-Path $env:LOCALAPPDATA 'Programs\LibreHardwareMonitor') })) }
      Write-Host ('[DryRun] would write LibreHardwareMonitor.config (127.0.0.1:' + $Port + ', web server on, auth off, Start Minimized + Minimize To Tray + Minimize On Close)')
      if (-not $NoAutostart) { Write-Host '[DryRun] would register the AtLogOn scheduled task LibreHardwareMonitor (Highest) if missing' }
      if (-not $NoStart) { Write-Host ('[DryRun] would start LHM and wait for http://127.0.0.1:' + $Port + '/data.json') }
    }
  }
  if (-not $SkipPlugin) { Write-Host ('[DryRun] would run: dsh plugin --profile ' + $DshProfile + ' add ' + $pluginSpecFinal) }
  Write-Host '[DryRun] no changes were made.'
  exit 0
}

# ---------------------------------------------------------------------------
# Maybe self-elevate (only when LHM setup actually needs Administrator rights)
# ---------------------------------------------------------------------------
if (-not $SkipLhm -and -not $isAdmin -and -not $NoElevate) {
  $needElevation = (-not $lhmWeb) -or (-not $lhmDirFound) -or (-not $lhmConfigOk) -or ((-not $NoAutostart) -and ((-not $lhmTaskOk) -or (-not $lhmTaskPointsHere)))
  if ($needElevation) {
    Write-Step 'Administrator privileges are needed for LibreHardwareMonitor setup. Relaunching elevated (approve the UAC prompt)...'
    $selfText = $null
    if ($PSCommandPath -and (Test-Path -LiteralPath $PSCommandPath)) { $selfText = [System.IO.File]::ReadAllText($PSCommandPath) }
    if (-not $selfText) { try { $selfText = $MyInvocation.MyCommand.ScriptBlock.ToString() } catch { } }
    if (-not $selfText) { throw 'Cannot self-elevate (script source unavailable). Run PowerShell as Administrator and rerun.' }
    $tmpScript = Join-Path $env:TEMP 'dsh-sysmon-plus-install-elevated.ps1'
    [System.IO.File]::WriteAllText($tmpScript, $selfText, (New-Object System.Text.UTF8Encoding($false)))
    $elev = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $tmpScript, '-DshProfile', $DshProfile, '-Port', [string]$Port, '-LhmVersion', $LhmVersion)
    if ($Repo) { $elev += @('-Repo', $Repo) }
    if ($LhmDir) { $elev += @('-LhmDir', $LhmDir) }
    if ($LhmZip) { $elev += @('-LhmZip', $LhmZip) }
    if (-not $SkipPlugin) { $elev += @('-PluginSource', $pluginSpecFinal) }
    if ($SkipPlugin) { $elev += '-SkipPlugin' }
    if ($NoAutostart) { $elev += '-NoAutostart' }
    if ($NoStart) { $elev += '-NoStart' }
    $argStr = ($elev | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }) -join ' '
    try {
      $elevProc = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argStr -PassThru -Wait
      exit $elevProc.ExitCode
    } catch {
      throw ('Elevation was cancelled or failed: ' + $_.Exception.Message + ' - run this command again from an Administrator PowerShell if needed.')
    }
  }
}

# ---------------------------------------------------------------------------
# 1) LibreHardwareMonitor
# ---------------------------------------------------------------------------
if (-not $SkipLhm) {
  if (-not $lhmDirFound) {
    $targetDir = if ($LhmDir) { $LhmDir } else { Join-Path $env:LOCALAPPDATA 'Programs\LibreHardwareMonitor' }
    Write-Step ('Installing LibreHardwareMonitor v' + $LhmVersion + ' to ' + $targetDir)
    New-Item -ItemType Directory -Path $targetDir -Force | Out-Null

    $zipToUse = $LhmZip
    if (-not $zipToUse) {
      $zipToUse = Join-Path $env:TEMP ('LibreHardwareMonitor-' + $LhmVersion + '.zip')
      $url = 'https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/download/v' + $LhmVersion + '/LibreHardwareMonitor.zip'
      Write-Step ('Downloading ' + $url)
      try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
      Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zipToUse
    }
    if (-not (Test-Path -LiteralPath $zipToUse)) { throw ('LHM zip not found: ' + $zipToUse) }

    if ($LhmVersion -eq '0.9.6') {
      $expect = '086D9F1B5A99E643EDC2CFAAAC16051685B551E4C5AC0B32A57C58C0E529C001'
      $actual = (Get-FileHash -LiteralPath $zipToUse -Algorithm SHA256).Hash
      if ($actual -ne $expect) { throw ('LibreHardwareMonitor zip SHA-256 mismatch: ' + $actual) }
      Write-Ok 'LHM zip SHA-256 verified (v0.9.6)'
    }
    Expand-Archive -LiteralPath $zipToUse -DestinationPath $targetDir -Force
    if (-not (Test-Path -LiteralPath (Join-Path $targetDir 'LibreHardwareMonitor.exe'))) { throw 'LHM archive did not contain LibreHardwareMonitor.exe' }
    Write-Ok ('LHM extracted to ' + $targetDir)
    $lhmDirFound = $targetDir
  } else {
    Write-Ok ('Found LibreHardwareMonitor: ' + $lhmDirFound)
  }

  Write-Step ('Ensuring LibreHardwareMonitor.config (web 127.0.0.1:' + $Port + '; Start Minimized + Minimize To Tray + Minimize On Close)')
  $cfgChanged = Write-LhmConfig -Dir $lhmDirFound -ListenPort $Port
  if ($cfgChanged) { Write-Ok 'LibreHardwareMonitor.config updated (web + tray settings).' } else { Write-Ok 'LibreHardwareMonitor.config already has the required web + tray settings.' }

  $lhmTask = Get-LhmTask
  $lhmTaskOk = ($null -ne $lhmTask -and $lhmTask.State -ne 'Disabled')
  $taskPointsHere = $false
  if ($lhmTaskOk -and $lhmTask.Actions -and $lhmTask.Actions.Count -gt 0) {
    $taskExe = $lhmTask.Actions[0].Execute -replace '"', ''
    $taskPointsHere = ($taskExe -ieq (Join-Path $lhmDirFound 'LibreHardwareMonitor.exe'))
  }
  if (-not $NoAutostart -and (-not $lhmTaskOk -or -not $taskPointsHere)) {
    if (Test-IsAdmin) {
      Write-Step 'Registering AtLogOn scheduled task LibreHardwareMonitor (Highest)...'
      Register-LhmTask -Dir $lhmDirFound
      Write-Ok 'Scheduled task registered.'
    } else {
      Write-WarnMsg 'Cannot register the scheduled task without elevation. Rerun as Administrator if autostart is needed.'
    }
  } elseif ($lhmTaskOk -and $taskPointsHere) {
    Write-Ok 'Autostart scheduled task already present (AtLogOn, Highest).'
  }

  $wasWeb = Test-LhmWeb $Port
  if ($wasWeb -and $cfgChanged -and -not $NoStart) {
    Write-Step 'Restarting LibreHardwareMonitor to apply the new tray settings...'
    try { Stop-ScheduledTask -TaskName $LhmTaskName -ErrorAction Stop } catch { }
    try { Get-Process -Name 'LibreHardwareMonitor' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction Stop } catch { Write-WarnMsg ('Could not stop old LHM process: ' + $_.Exception.Message) }
    Start-Sleep -Seconds 2
  }

  if (-not $NoStart) {
    if (-not (Test-LhmWeb $Port)) {
      Write-Step 'Starting LibreHardwareMonitor...'
      if (Test-IsAdmin) { try { Start-ScheduledTask -TaskName $LhmTaskName -ErrorAction Stop } catch { } }
      if (-not (Test-LhmWeb $Port)) {
        try { Start-Process -FilePath (Join-Path $lhmDirFound 'LibreHardwareMonitor.exe') -WorkingDirectory $lhmDirFound } catch { Write-WarnMsg ('Could not start LHM directly: ' + $_.Exception.Message) }
      }
      $ok = $false
      for ($i = 0; $i -lt 40; $i++) {
        if (Test-LhmWeb $Port) { $ok = $true; break }
        Start-Sleep -Seconds 1
      }
      if ($ok) { Write-Ok ('LHM web is up: http://127.0.0.1:' + $Port + '/data.json') }
      else { Write-WarnMsg ('LHM web did not respond within 40s at http://127.0.0.1:' + $Port + '/data.json. Check LibreHardwareMonitor / Task Scheduler, then rerun.') }
    } else {
      Write-Ok ('LHM web is up: http://127.0.0.1:' + $Port + '/data.json')
    }
  }

  if (Test-LhmConfigGood -Dir $lhmDirFound -ListenPort $Port) {
    Write-Ok 'LHM tray settings verified: Start Minimized + Minimize To Tray + Minimize On Close.'
  } else {
    Write-WarnMsg 'LHM tray settings could not be verified in LibreHardwareMonitor.config.'
  }
}

# ---------------------------------------------------------------------------
# 2) dsh-sysmon-plus plugin
# ---------------------------------------------------------------------------
if (-not $SkipPlugin) {
  Write-Step ('Installing dsh-sysmon-plus into DSH profile "' + $DshProfile + '" ...')
  Invoke-DshPluginAdd -Spec $pluginSpecFinal -ProfileName $DshProfile
  Write-Ok ('dsh-sysmon-plus installed from: ' + $pluginSpecFinal)
} else {
  Write-Ok 'Skipped plugin installation (-SkipPlugin).'
}

Write-Host ''
Write-Host 'All done.' -ForegroundColor Green
Write-Host ('  LHM data : http://127.0.0.1:' + $Port + '/data.json')
Write-Host '  If the Sysmon page is not in the DSH sidebar yet, quit and restart DSH NEXT once (host plugins load at startup; client UI hot-reloads).'
Write-Host '  Then open the Sysmon page and check: system tiles + header temperature chip.'
