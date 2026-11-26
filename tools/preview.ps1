# Brow Beauty Hub - one-click local preview.
#
#   START.bat        -> preview.ps1 start
#   START_ADMIN.bat  -> preview.ps1 admin
#   STOP.bat         -> preview.ps1 stop
#
# Settings come from .env.preview in the project root (Git-ignored).
# Only processes started from THIS project folder are ever stopped, and the
# database container is stopped, never removed, so no data is lost.

param(
  [ValidateSet("start", "stop", "admin", "status")]
  [string]$Action = "start",
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$StateDir = Join-Path $Root ".preview"
$StateFile = Join-Path $StateDir "pids.json"
$LogDir = Join-Path $Root "logs"
$EnvFile = Join-Path $Root ".env.preview"
$EnvExample = Join-Path $Root ".env.preview.example"

function Write-Step([string]$Message) { Write-Host "  - $Message" }
function Write-Good([string]$Message) { Write-Host "  OK $Message" -ForegroundColor Green }
function Write-Warn([string]$Message) { Write-Host "  !  $Message" -ForegroundColor Yellow }

function Stop-WithError([string]$Message) {
  Write-Host ""
  Write-Host "  ERROR: $Message" -ForegroundColor Red
  Write-Host ""
  exit 1
}

# ------------------------------------------------------------------ settings

function Read-EnvFile {
  if (-not (Test-Path $EnvFile)) {
    if (Test-Path $EnvExample) {
      Copy-Item $EnvExample $EnvFile
      Stop-WithError ".env.preview was missing, so a template was created at $EnvFile. Fill in the passwords, then run START.bat again."
    }
    Stop-WithError "Settings file not found: $EnvFile"
  }

  $values = @{}
  foreach ($line in Get-Content $EnvFile) {
    $trimmed = $line.Trim()
    if ($trimmed -eq "" -or $trimmed.StartsWith("#")) { continue }
    $at = $trimmed.IndexOf("=")
    if ($at -lt 1) { continue }
    $values[$trimmed.Substring(0, $at).Trim()] = $trimmed.Substring($at + 1).Trim()
  }

  foreach ($required in @("PORT", "FRONTEND_PORT", "PREVIEW_DB_CONTAINER", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD", "ADMIN_JWT_SECRET")) {
    if (-not $values.ContainsKey($required) -or $values[$required] -eq "") {
      Stop-WithError "$required is missing in .env.preview"
    }
  }
  return $values
}

# ---------------------------------------------------------- process tracking

function Read-State {
  if (Test-Path $StateFile) {
    try { return Get-Content $StateFile -Raw | ConvertFrom-Json } catch { }
  }
  return $null
}

function Save-State([int]$BackendPid, [int]$FrontendPid) {
  if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Path $StateDir | Out-Null }
  @{ backend = $BackendPid; frontend = $FrontendPid } | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
}

function Get-PortOwner([int]$Port) {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $conn) { return $null }
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $($conn.OwningProcess)" -ErrorAction SilentlyContinue
  return [pscustomobject]@{
    Pid         = [int]$conn.OwningProcess
    Name        = if ($proc) { $proc.Name } else { "unknown" }
    CommandLine = if ($proc) { [string]$proc.CommandLine } else { "" }
  }
}

# A process belongs to this preview only if we recorded its PID or its command
# line points into this project folder. Anything else is left alone.
function Test-OurProcess($Owner) {
  if (-not $Owner) { return $false }
  $state = Read-State
  if ($state -and ($Owner.Pid -eq $state.backend -or $Owner.Pid -eq $state.frontend)) { return $true }
  return ($Owner.Name -eq "node.exe" -and $Owner.CommandLine.ToLower().Contains($Root.ToLower()))
}

# ------------------------------------------------------------------- docker

function Test-DockerReady {
  cmd /c "docker info --format {{.ServerVersion}} >nul 2>nul"
  return ($LASTEXITCODE -eq 0)
}

function Start-DockerIfNeeded {
  if (Test-DockerReady) { Write-Good "Docker is running"; return }

  $candidates = @(
    "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
    "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe"
  )
  $exe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $exe) { Stop-WithError "Docker Desktop is not installed or could not be found." }

  Write-Step "Starting Docker Desktop (this can take a minute)..."
  Start-Process -FilePath $exe | Out-Null

  $deadline = (Get-Date).AddSeconds(180)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 3
    if (Test-DockerReady) { Write-Good "Docker is running"; return }
  }
  Stop-WithError "Docker Desktop did not become ready within 3 minutes. Open it manually, wait until it says 'Engine running', then run START.bat again."
}

function Get-ContainerState([string]$Name) {
  $out = cmd /c "docker inspect -f {{.State.Running}} $Name 2>nul"
  if ($LASTEXITCODE -ne 0) { return "missing" }
  if ("$out".Trim() -eq "true") { return "running" }
  return "stopped"
}

function Start-Database($cfg) {
  $name = $cfg["PREVIEW_DB_CONTAINER"]
  $state = Get-ContainerState $name

  if ($state -eq "missing") {
    $owner = Get-PortOwner ([int]$cfg["DB_PORT"])
    if ($owner) { Stop-WithError "Port $($cfg['DB_PORT']) is already used by $($owner.Name) (PID $($owner.Pid)). Change DB_PORT in .env.preview." }

    Write-Step "Creating the preview database container '$name' (first run)..."
    cmd /c "docker run -d --name $name -e POSTGRES_DB=$($cfg['DB_NAME']) -e POSTGRES_USER=$($cfg['DB_USER']) -e POSTGRES_PASSWORD=$($cfg['DB_PASSWORD']) -e TZ=Australia/Sydney -p 127.0.0.1:$($cfg['DB_PORT']):5432 postgres:16-alpine >nul"
    if ($LASTEXITCODE -ne 0) { Stop-WithError "Could not create the database container." }
  }
  elseif ($state -eq "stopped") {
    Write-Step "Starting the preview database..."
    cmd /c "docker start $name >nul"
    if ($LASTEXITCODE -ne 0) {
      Stop-WithError "Could not start '$name'. Another program may be using port $($cfg['DB_PORT'])."
    }
  }

  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline) {
    cmd /c "docker exec $name pg_isready -U $($cfg['DB_USER']) -d $($cfg['DB_NAME']) >nul 2>nul"
    if ($LASTEXITCODE -eq 0) { Write-Good "Database is ready"; return }
    Start-Sleep -Seconds 1
  }
  Stop-WithError "The database did not become ready. Check 'docker logs $name'."
}

# ------------------------------------------------------------------ services

function Test-Url([string]$Url) {
  try {
    $res = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
    return ($res.StatusCode -ge 200 -and $res.StatusCode -lt 500)
  } catch {
    return $false
  }
}

function Show-LogTail([string]$Name) {
  foreach ($file in @("$LogDir\preview-$Name.log", "$LogDir\preview-$Name.err.log")) {
    if (Test-Path $file) {
      Write-Host "  --- last lines of $file ---" -ForegroundColor DarkGray
      Get-Content $file -Tail 15 | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray }
    }
  }
}

function Install-IfNeeded([string]$Dir) {
  if (-not (Test-Path (Join-Path $Dir "node_modules"))) {
    Write-Step "Installing packages in $Dir (first run only)..."
    Push-Location $Dir
    try { cmd /c "npm ci --no-audit --no-fund" } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { Stop-WithError "npm ci failed in $Dir" }
  }
}

# Starts one Node service hidden in the background, or reuses ours if it is
# already listening. Returns the PID.
function Start-NodeService([string]$Name, [int]$Port, [string]$WorkDir, [string[]]$NodeArgs, [string]$HealthUrl) {
  $owner = Get-PortOwner $Port
  if ($owner) {
    if ((Test-OurProcess $owner) -and (Test-Url $HealthUrl)) {
      Write-Good "$Name is already running on port $Port"
      return $owner.Pid
    }
    if (Test-OurProcess $owner) {
      Write-Warn "$Name on port $Port is not responding; restarting it"
      cmd /c "taskkill /PID $($owner.Pid) /T /F >nul 2>nul"
      Start-Sleep -Seconds 1
    }
    else {
      Stop-WithError "Port $Port is already used by another program: $($owner.Name) (PID $($owner.Pid)). Close it, or change the port in .env.preview."
    }
  }

  if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
  $out = "$LogDir\preview-$Name.log"
  $err = "$LogDir\preview-$Name.err.log"

  Write-Step "Starting $Name on port $Port..."
  $proc = Start-Process -FilePath "node" -ArgumentList $NodeArgs -WorkingDirectory $WorkDir `
    -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru

  $deadline = (Get-Date).AddSeconds(90)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 1
    if ($proc.HasExited) {
      Show-LogTail $Name
      Stop-WithError "$Name stopped while starting. See the log above."
    }
    if (Test-Url $HealthUrl) {
      Write-Good "$Name is ready"
      return $proc.Id
    }
  }

  Show-LogTail $Name
  Stop-WithError "$Name did not respond on port $Port within 90 seconds."
}

function Start-Preview([string]$OpenPath) {
  Write-Host ""
  Write-Host "  Brow Beauty Hub - starting the local preview" -ForegroundColor Cyan
  Write-Host ""

  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Stop-WithError "Node.js is not installed. Install it from https://nodejs.org and try again."
  }

  $cfg = Read-EnvFile
  Start-DockerIfNeeded
  Start-Database $cfg

  # Child processes inherit these.
  foreach ($key in $cfg.Keys) { Set-Item -Path "env:$key" -Value $cfg[$key] }

  $backendDir = Join-Path $Root "backend"
  $frontendDir = Join-Path $Root "frontend\beautyParlor"
  Install-IfNeeded $backendDir
  Install-IfNeeded $frontendDir

  $apiPort = [int]$cfg["PORT"]
  $webPort = [int]$cfg["FRONTEND_PORT"]

  # Absolute paths in the command line let STOP.bat recognise these processes.
  $backendPid = Start-NodeService "backend" $apiPort $backendDir `
    @("`"$backendDir\src\server.js`"") "http://127.0.0.1:$apiPort/api/health"

  $frontendPid = Start-NodeService "frontend" $webPort $frontendDir `
    @("`"$frontendDir\node_modules\vite\bin\vite.js`"", "--port", "$webPort", "--strictPort", "--host", "localhost") `
    "http://localhost:$webPort/"

  Save-State $backendPid $frontendPid

  $url = "http://localhost:$webPort$OpenPath"
  Write-Host ""
  Write-Host "  Brow Beauty Hub is running" -ForegroundColor Green
  Write-Host "    Website:  http://localhost:$webPort"
  Write-Host "    Admin:    http://localhost:$webPort/admin   (user: $($cfg['ADMIN_USERNAME']))"
  Write-Host "    Logs:     $LogDir"
  Write-Host "    Stop it with STOP.bat"
  Write-Host ""

  if (-not $NoBrowser) { Start-Process $url | Out-Null }
}

function Stop-Preview {
  Write-Host ""
  Write-Host "  Brow Beauty Hub - stopping the local preview" -ForegroundColor Cyan
  Write-Host ""

  $cfg = Read-EnvFile
  $state = Read-State
  $stopped = 0

  foreach ($entry in @(@{ Name = "frontend"; Port = [int]$cfg["FRONTEND_PORT"] }, @{ Name = "backend"; Port = [int]$cfg["PORT"] })) {
    $owner = Get-PortOwner $entry.Port
    if ($owner -and (Test-OurProcess $owner)) {
      cmd /c "taskkill /PID $($owner.Pid) /T /F >nul 2>nul"
      Write-Good "Stopped $($entry.Name) (port $($entry.Port))"
      $stopped++
    }
    elseif ($owner) {
      Write-Warn "Port $($entry.Port) belongs to another program ($($owner.Name), PID $($owner.Pid)); left running"
    }
    else {
      Write-Step "$($entry.Name) was not running"
    }
  }

  # Recorded processes that are still alive but not listening (stuck starting).
  if ($state) {
    foreach ($procId in @($state.backend, $state.frontend)) {
      if ($procId -and (Get-Process -Id $procId -ErrorAction SilentlyContinue)) {
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $procId" -ErrorAction SilentlyContinue
        if ($proc -and $proc.Name -eq "node.exe") {
          cmd /c "taskkill /PID $procId /T /F >nul 2>nul"
          $stopped++
        }
      }
    }
  }

  if (Test-Path $StateFile) { Remove-Item $StateFile -Force }

  if (Test-DockerReady) {
    $name = $cfg["PREVIEW_DB_CONTAINER"]
    if ((Get-ContainerState $name) -eq "running") {
      cmd /c "docker stop $name >nul"
      Write-Good "Stopped the preview database (data kept)"
    }
    else {
      Write-Step "The preview database was not running"
    }
  }
  else {
    Write-Step "Docker is not running, so the database is already stopped"
  }

  Write-Host ""
  Write-Host "  Done. Docker Desktop and your other projects were not touched." -ForegroundColor Green
  Write-Host ""
}

function Show-Status {
  $cfg = Read-EnvFile
  foreach ($entry in @(@{ Name = "backend"; Port = [int]$cfg["PORT"] }, @{ Name = "frontend"; Port = [int]$cfg["FRONTEND_PORT"] })) {
    $owner = Get-PortOwner $entry.Port
    if ($owner) { Write-Host "  $($entry.Name): port $($entry.Port) -> $($owner.Name) PID $($owner.Pid) (ours: $(Test-OurProcess $owner))" }
    else { Write-Host "  $($entry.Name): not running" }
  }
  if (Test-DockerReady) { Write-Host "  database: $(Get-ContainerState $cfg['PREVIEW_DB_CONTAINER'])" }
  else { Write-Host "  database: Docker not running" }
}

switch ($Action) {
  "start" { Start-Preview "/" }
  "admin" { Start-Preview "/admin" }
  "stop" { Stop-Preview }
  "status" { Show-Status }
}
exit 0
