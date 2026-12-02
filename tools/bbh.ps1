# Brow Beauty Hub - Windows helper used by SETUP.bat, START.bat, STOP.bat,
# BACKUP.bat, RESTORE.bat, UPDATE.bat and IMPORT_PREVIOUS_WEBSITE.bat. Works in Windows PowerShell 5.1.
#
#   powershell -ExecutionPolicy Bypass -File tools\bbh.ps1 <setup|start|stop|backup|restore|update|status|import-previous>
#
# Everything runs in Docker Desktop: the owner does not need Node.js or
# PostgreSQL installed. Data lives in Docker volumes and is never deleted by
# these scripts ("stop" stops containers; it never removes volumes).

param(
  [ValidateSet("setup", "start", "stop", "backup", "restore", "update", "status", "import-previous")]
  [string]$Action = "start",
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
# Automated installs and tests can suppress opening the browser.
if ($env:BBH_NO_BROWSER -eq "1") { $NoBrowser = [switch]$true }
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$EnvFile = Join-Path $Root ".env"
$EnvExample = Join-Path $Root ".env.example"
$BackupRoot = Join-Path $Root "backups"

function Write-Title([string]$Text) {
  Write-Host ""
  Write-Host "  $Text" -ForegroundColor Cyan
  Write-Host "  $('-' * $Text.Length)" -ForegroundColor DarkCyan
}
function Write-Step([string]$Text) { Write-Host "  - $Text" }
function Write-Good([string]$Text) { Write-Host "  OK  $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "  !   $Text" -ForegroundColor Yellow }
function Stop-WithError([string]$Text) {
  Write-Host ""
  Write-Host "  PROBLEM: $Text" -ForegroundColor Red
  Write-Host ""
  exit 1
}

# ------------------------------------------------------------------ settings

function Read-Settings {
  $values = @{}
  if (-not (Test-Path $EnvFile)) { return $values }
  foreach ($line in Get-Content $EnvFile) {
    $t = $line.Trim()
    if ($t -eq "" -or $t.StartsWith("#")) { continue }
    $at = $t.IndexOf("=")
    if ($at -lt 1) { continue }
    $values[$t.Substring(0, $at).Trim()] = $t.Substring($at + 1).Trim()
  }
  return $values
}

function Set-Setting([string]$Key, [string]$Value) {
  $lines = @()
  if (Test-Path $EnvFile) { $lines = @(Get-Content $EnvFile) }
  $found = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "^\s*$([regex]::Escape($Key))\s*=") {
      $lines[$i] = "$Key=$Value"
      $found = $true
    }
  }
  if (-not $found) { $lines += "$Key=$Value" }
  # UTF-8 without a byte-order mark, which Docker Compose reads correctly.
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($EnvFile, [string[]]$lines, $utf8)
}

function New-Secret([int]$Bytes = 36) {
  $buffer = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($buffer)
  return ([Convert]::ToBase64String($buffer)).Replace("+", "A").Replace("/", "B").Replace("=", "")
}

function Get-WebsitePort {
  $s = Read-Settings
  if ($s.ContainsKey("WEBSITE_PORT") -and $s["WEBSITE_PORT"] -ne "") { return [int]$s["WEBSITE_PORT"] }
  return 8080
}

# -------------------------------------------------------------------- docker

function Invoke-Compose {
  # Runs "docker compose" with the given arguments and stops on failure.
  & docker compose @args
  if ($LASTEXITCODE -ne 0) { Stop-WithError "Docker could not complete: docker compose $($args -join ' ')" }
}

function Test-DockerInstalled {
  $cmd = Get-Command docker -ErrorAction SilentlyContinue
  if (-not $cmd) {
    Write-Host ""
    Write-Host "  Docker Desktop is not installed." -ForegroundColor Red
    Write-Host "  1. Download it from https://www.docker.com/products/docker-desktop/"
    Write-Host "  2. Install it with the default options and restart the computer if asked."
    Write-Host "  3. Open Docker Desktop once and accept its terms."
    Write-Host "  4. Run SETUP.bat again."
    Start-Process "https://www.docker.com/products/docker-desktop/" -ErrorAction SilentlyContinue
    exit 1
  }
}

function Start-DockerEngine {
  & docker info *> $null
  if ($LASTEXITCODE -eq 0) { return }

  Write-Step "Starting Docker Desktop (this can take a minute)..."
  $candidates = @(
    "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
    "${env:ProgramFiles(x86)}\Docker\Docker\Docker Desktop.exe",
    "$env:LOCALAPPDATA\Docker\Docker Desktop.exe"
  )
  $exe = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
  if ($exe) { Start-Process $exe } else { Write-Warn "Open Docker Desktop from the Start menu." }

  for ($i = 0; $i -lt 90; $i++) {
    Start-Sleep -Seconds 2
    & docker info *> $null
    if ($LASTEXITCODE -eq 0) {
      Write-Good "Docker is running"
      return
    }
  }
  Stop-WithError "Docker Desktop did not start. Open it from the Start menu, wait until it says 'Engine running', then try again."
}

function Test-ComposeAvailable {
  & docker compose version *> $null
  if ($LASTEXITCODE -ne 0) { Stop-WithError "This Docker version has no 'docker compose'. Update Docker Desktop and try again." }
}

function Test-PortFree([int]$Port) {
  $owner = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  return -not $owner
}

function Test-OurWebsiteRunning {
  $running = & docker compose ps --status running --services 2>$null
  return ($running -contains "frontend")
}

function Wait-Healthy([int]$Port, [int]$Seconds = 300) {
  Write-Step "Waiting for the website to be ready..."
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://localhost:$Port/api/health"
      if ($r.StatusCode -eq 200) {
        Write-Good "The website and database are running"
        return $true
      }
    } catch { }
    Start-Sleep -Seconds 3
  }
  Write-Warn "The website did not answer in time. Recent messages from the server:"
  & docker compose logs --tail 40 backend
  return $false
}

function Show-Addresses([int]$Port) {
  Write-Host ""
  Write-Host "  Website:          http://localhost:$Port" -ForegroundColor Green
  Write-Host "  Admin dashboard:  http://localhost:$Port/admin" -ForegroundColor Green
  Write-Host ""
  Write-Host "  This copy runs on this computer only, for setup and testing."
  Write-Host "  Customers can only book and buy once it is hosted on a server (see DEPLOYMENT.md)."
  Write-Host ""
}

function Get-DbScalar([string]$Sql) {
  $s = Read-Settings
  $user = "beauty_user"; if ($s["DB_USER"]) { $user = $s["DB_USER"] }
  $db = "beauty_parlour_db"; if ($s["DB_NAME"]) { $db = $s["DB_NAME"] }
  $out = & docker compose exec -T db psql -U $user -d $db -tAc $Sql 2>$null
  return ("$out").Trim()
}

# ------------------------------------------------------------------- actions

function Initialize-Settings {
  if (-not (Test-Path $EnvFile)) {
    Copy-Item $EnvExample $EnvFile
    Write-Good "Created the settings file (.env)"
  }
  $s = Read-Settings
  if (-not $s["DB_PASSWORD"] -or $s["DB_PASSWORD"] -like "replace-with*") { Set-Setting "DB_PASSWORD" (New-Secret 24); Write-Good "Generated a database password" }
  if (-not $s["ADMIN_JWT_SECRET"] -or $s["ADMIN_JWT_SECRET"].Length -lt 32 -or $s["ADMIN_JWT_SECRET"] -like "replace-with*") { Set-Setting "ADMIN_JWT_SECRET" (New-Secret 48); Write-Good "Generated a sign-in secret" }
  if (-not $s["INVOICE_SECRET"]) { Set-Setting "INVOICE_SECRET" (New-Secret 32) }
  if ($s["ADMIN_PASSWORD"] -like "replace-with*" -or $s["ADMIN_PASSWORD"] -like "choose-*") { Set-Setting "ADMIN_PASSWORD" "" }
  if (-not $s["NODE_ENV"]) { Set-Setting "NODE_ENV" "production" }

  # Use 8080 if it is free; otherwise the first free port after it.
  $port = Get-WebsitePort
  if (-not (Test-OurWebsiteRunning) -and -not (Test-PortFree $port)) {
    $newPort = $null
    foreach ($p in 8081..8099) { if (Test-PortFree $p) { $newPort = $p; break } }
    if (-not $newPort) { Stop-WithError "Ports 8080 to 8099 are all in use. Close other programs and try again." }
    Write-Warn "Port $port is used by another program, so the website will use port $newPort."
    Set-Setting "WEBSITE_PORT" "$newPort"
    $s = Read-Settings
    if ($s["PUBLIC_SITE_URL"] -match "localhost") { Set-Setting "PUBLIC_SITE_URL" "http://localhost:$newPort" }
    if ($s["FRONTEND_URL"] -match "localhost") { Set-Setting "FRONTEND_URL" "http://localhost:$newPort" }
  }
}

function New-OwnerAccount {
  $count = Get-DbScalar "SELECT COUNT(*) FROM admin_users WHERE role = 'owner' AND is_active"
  if ($count -match "^\d+$" -and [int]$count -gt 0) {
    Write-Good "An owner account already exists"
    return
  }

  # Unattended setup (developers, automated tests): BBH_OWNER_USERNAME,
  # BBH_OWNER_PASSWORD and optionally BBH_OWNER_NAME / BBH_OWNER_EMAIL.
  if ($env:BBH_OWNER_USERNAME -and $env:BBH_OWNER_PASSWORD) {
    $env:NEW_ADMIN_PASSWORD = $env:BBH_OWNER_PASSWORD
    $auto = @("compose", "exec", "-T", "-e", "NEW_ADMIN_PASSWORD", "backend", "node", "scripts/create-admin-user.js", "--username", $env:BBH_OWNER_USERNAME.ToLower(), "--role", "owner", "--name", $(if ($env:BBH_OWNER_NAME) { $env:BBH_OWNER_NAME } else { $env:BBH_OWNER_USERNAME }))
    if ($env:BBH_OWNER_EMAIL) { $auto += @("--email", $env:BBH_OWNER_EMAIL) }
    & docker @auto
    $code = $LASTEXITCODE
    Remove-Item Env:NEW_ADMIN_PASSWORD -ErrorAction SilentlyContinue
    if ($code -ne 0) { Stop-WithError "The owner account could not be created." }
    Write-Good "Owner account created"
    return
  }

  Write-Title "Create the owner's admin account"
  Write-Host "  This is the account the business owner signs in with. Keep the password private."
  $username = Read-Host "  Username (letters and numbers, e.g. simran)"
  if (-not $username) { $username = "owner" }
  $username = $username.Trim().ToLower()
  $name = Read-Host "  Full name (shown in the dashboard)"
  if (-not $name) { $name = $username }
  $email = Read-Host "  Email address (for password resets; optional)"

  while ($true) {
    $p1 = Read-Host "  Password (10+ characters, letters and numbers)" -AsSecureString
    $p2 = Read-Host "  Type the password again" -AsSecureString
    $plain1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1))
    $plain2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p2))
    if ($plain1 -ne $plain2) { Write-Warn "The passwords do not match. Try again."; continue }
    if ($plain1.Length -lt 10 -or $plain1 -notmatch "[A-Za-z]" -or $plain1 -notmatch "[0-9]") {
      Write-Warn "Use at least 10 characters with letters and numbers."
      continue
    }
    break
  }

  # The password is handed to Docker through an environment variable, so it
  # never appears on a command line.
  $env:NEW_ADMIN_PASSWORD = $plain1
  $dockerArgs = @("compose", "exec", "-T", "-e", "NEW_ADMIN_PASSWORD", "backend", "node", "scripts/create-admin-user.js", "--username", $username, "--role", "owner", "--name", $name)
  if ($email) { $dockerArgs += @("--email", $email.Trim()) }
  & docker @dockerArgs
  $code = $LASTEXITCODE
  Remove-Item Env:\NEW_ADMIN_PASSWORD -ErrorAction SilentlyContinue
  $plain1 = $null; $plain2 = $null
  if ($code -ne 0) { Stop-WithError "The owner account could not be created. Run SETUP.bat again." }
  Write-Good "Owner account '$username' created"
}

function Invoke-Setup {
  Write-Title "Brow Beauty Hub - first-time setup"
  Test-DockerInstalled
  Start-DockerEngine
  Test-ComposeAvailable
  Write-Good "Docker Desktop is ready"

  Initialize-Settings
  $port = Get-WebsitePort

  Write-Step "Building and starting the website, API and database (the first time takes several minutes)..."
  Invoke-Compose up -d --build
  if (-not (Wait-Healthy $port 420)) { Stop-WithError "Setup could not finish. See the messages above, then run SETUP.bat again." }

  $migrations = Get-DbScalar "SELECT COUNT(*) FROM schema_migrations"
  Write-Good "Database ready ($migrations upgrade steps applied)"

  New-OwnerAccount
  Show-Addresses $port
  if (-not $NoBrowser) { Start-Process "http://localhost:$port/admin" }
}

function Invoke-Start {
  Write-Title "Starting Brow Beauty Hub"
  Test-DockerInstalled
  if (-not (Test-Path $EnvFile)) {
    # First start in this folder: run the one-time setup instead of failing.
    Write-Warn "First start in this folder, so the one-time setup runs now."
    Invoke-Setup
    return
  }
  Start-DockerEngine
  $port = Get-WebsitePort
  Invoke-Compose up -d
  if (Wait-Healthy $port 240) {
    Show-Addresses $port
    if (-not $NoBrowser) { Start-Process "http://localhost:$port" }
  } else {
    Stop-WithError "The website did not start. Try STOP.bat then START.bat, or restart Docker Desktop."
  }
}

function Invoke-Stop {
  Write-Title "Stopping Brow Beauty Hub"
  & docker info *> $null
  if ($LASTEXITCODE -ne 0) { Write-Good "Docker is not running, so nothing is running."; return }
  # "stop" keeps every container and volume: bookings, orders and uploaded
  # pictures are all kept. Never "down -v".
  Invoke-Compose stop
  Write-Good "Stopped. All data is kept. Run START.bat to start again."
}

function Invoke-Backup {
  Write-Title "Backing up the database and uploaded pictures"
  Start-DockerEngine
  $s = Read-Settings
  $running = & docker compose ps --status running --services 2>$null
  if (-not ($running -contains "db") -or -not ($running -contains "backend")) {
    Write-Step "Starting Brow Beauty Hub for the backup..."
    Invoke-Compose up -d
    Wait-Healthy (Get-WebsitePort) 240 | Out-Null
  }

  $stamp = Get-Date -Format "yyyy-MM-dd_HHmm"
  $target = Join-Path $BackupRoot $stamp
  New-Item -ItemType Directory -Force -Path $target | Out-Null

  $user = "beauty_user"; if ($s["DB_USER"]) { $user = $s["DB_USER"] }
  $db = "beauty_parlour_db"; if ($s["DB_NAME"]) { $db = $s["DB_NAME"] }

  # Written inside the container, then copied out, so the binary file is never
  # altered by PowerShell's text handling.
  Invoke-Compose exec -T db pg_dump -U $user -d $db -Fc --no-owner -f /tmp/bbh-backup.dump
  Invoke-Compose cp "db:/tmp/bbh-backup.dump" (Join-Path $target "database.dump")
  & docker compose exec -T db rm -f /tmp/bbh-backup.dump *> $null

  Invoke-Compose exec -T -u root backend sh -c "rm -f /tmp/bbh-media.tar.gz && tar -czf /tmp/bbh-media.tar.gz -C /app/media ."
  Invoke-Compose cp "backend:/tmp/bbh-media.tar.gz" (Join-Path $target "media.tar.gz")
  & docker compose exec -T -u root backend rm -f /tmp/bbh-media.tar.gz *> $null

  # Check the database backup can be read back.
  Invoke-Compose cp (Join-Path $target "database.dump") "db:/tmp/bbh-check.dump"
  & docker compose exec -T db pg_restore --list /tmp/bbh-check.dump *> $null
  $ok = $LASTEXITCODE -eq 0
  & docker compose exec -T db rm -f /tmp/bbh-check.dump *> $null
  if (-not $ok) { Stop-WithError "The backup file could not be verified. Try again." }

  $dbSize = [math]::Round((Get-Item (Join-Path $target "database.dump")).Length / 1KB)
  $mediaSize = [math]::Round((Get-Item (Join-Path $target "media.tar.gz")).Length / 1KB)
  Write-Good "Backup saved in backups\$stamp (database $dbSize KB, pictures $mediaSize KB)"
  Write-Host ""
  Write-Host "  Copy the backups folder to a USB drive or cloud storage regularly."
  Write-Host "  Backups contain customers' personal details: keep them private."
  Write-Host ""
}

function Get-DbNames {
  $s = Read-Settings
  $user = "beauty_user"; if ($s["DB_USER"]) { $user = $s["DB_USER"] }
  $db = "beauty_parlour_db"; if ($s["DB_NAME"]) { $db = $s["DB_NAME"] }
  return @{ User = $user; Db = $db }
}

function Restore-DatabaseFile([string]$DumpPath) {
  # Native tools print notices on stderr; with "Stop" Windows PowerShell 5.1
  # would treat them as fatal. Success is judged by exit codes instead.
  $ErrorActionPreference = "Continue"
  # The backup is loaded into a new, empty database first. Only when that has
  # fully worked is it swapped in for the current one, so a damaged file never
  # leaves the site half-restored. Starting from an empty database also means a
  # backup from an older version (or the previous website) is brought up to
  # date by the migrations when the API starts.
  $n = Get-DbNames
  $user = $n.User; $db = $n.Db; $incoming = "$($db)_incoming"

  Invoke-Compose up -d db
  Invoke-Compose stop frontend backend
  Invoke-Compose cp $DumpPath "db:/tmp/bbh-restore.dump"
  & docker compose exec -T db dropdb -U $user --if-exists $incoming *> $null
  Invoke-Compose exec -T db createdb -U $user -O $user $incoming
  & docker compose exec -T db pg_restore -U $user -d $incoming --no-owner --exit-on-error --single-transaction /tmp/bbh-restore.dump
  $restored = $LASTEXITCODE -eq 0
  & docker compose exec -T db rm -f /tmp/bbh-restore.dump *> $null
  if (-not $restored) {
    & docker compose exec -T db dropdb -U $user --if-exists $incoming *> $null
    & docker compose up -d *> $null
    Stop-WithError "The backup could not be restored. Nothing was changed; the website is running with its current data."
  }
  Invoke-Compose exec -T db dropdb -U $user --force $db
  Invoke-Compose exec -T db psql -U $user -d postgres -v ON_ERROR_STOP=1 -c "ALTER DATABASE $incoming RENAME TO $db"
  Write-Good "Database restored"
}

function Invoke-Restore {
  Write-Title "Restore a backup"
  Start-DockerEngine
  if (-not (Test-Path $BackupRoot)) { Stop-WithError "There is no backups folder yet." }
  # Copies of the previous website are brought in with IMPORT_PREVIOUS_WEBSITE.bat,
  # which also keeps the admin accounts, so they are not offered here.
  $folders = @(Get-ChildItem $BackupRoot -Directory | Where-Object { $_.Name -notlike "*_previous-website" -and (Test-Path (Join-Path $_.FullName "database.dump")) } | Sort-Object Name -Descending)
  if ($folders.Count -eq 0) { Stop-WithError "No backups found in the backups folder." }

  Write-Host "  Backups found:"
  for ($i = 0; $i -lt $folders.Count; $i++) { Write-Host ("   {0,2}. {1}" -f ($i + 1), $folders[$i].Name) }
  $choice = Read-Host "  Type the number of the backup to restore (or press Enter to cancel)"
  if (-not $choice) { Write-Host "  Cancelled."; return }
  $index = 0
  if (-not [int]::TryParse($choice, [ref]$index) -or $index -lt 1 -or $index -gt $folders.Count) { Stop-WithError "That is not one of the listed numbers." }
  $source = $folders[$index - 1].FullName

  Write-Host ""
  Write-Host "  WARNING: this replaces ALL current bookings, orders, products, website" -ForegroundColor Yellow
  Write-Host "  content and pictures with the backup from $($folders[$index - 1].Name)." -ForegroundColor Yellow
  $confirm = Read-Host "  Type RESTORE to continue"
  if ($confirm -ne "RESTORE") { Write-Host "  Cancelled. Nothing was changed."; return }

  Write-Step "Making a safety backup of the current data first..."
  Invoke-Backup

  Restore-DatabaseFile (Join-Path $source "database.dump")

  $media = Join-Path $source "media.tar.gz"
  if (Test-Path $media) {
    Invoke-Compose up -d backend
    Invoke-Compose cp $media "backend:/tmp/bbh-media.tar.gz"
    # Run as root: files copied in by Docker belong to root. Then hand them
    # back to the app user so new uploads and deletes keep working.
    Invoke-Compose exec -T -u root backend sh -c "find /app/media -mindepth 1 -delete && tar -xzf /tmp/bbh-media.tar.gz -C /app/media && chown -R node:node /app/media && rm -f /tmp/bbh-media.tar.gz"
    Write-Good "Pictures and videos restored"
  }

  Invoke-Compose up -d
  $port = Get-WebsitePort
  if (Wait-Healthy $port 240) { Show-Addresses $port }
}

function Find-PreviousSiteDatabase {
  # Native tools print notices on stderr; with "Stop" Windows PowerShell 5.1
  # would treat them as fatal. Success is judged by exit codes instead.
  $ErrorActionPreference = "Continue"
  # The earlier version of the website ran as its own Docker Compose project
  # (for example "beautyparloraus-codewithbackend"). Look for its database
  # container: a PostgreSQL "db" service that is not this installation's.
  $mine = @(& docker compose ps -aq db 2>$null)
  $found = @()
  foreach ($line in @(& docker ps -a --filter "label=com.docker.compose.service=db" --format "{{.ID}} {{.Names}} {{.Image}} {{.State}}")) {
    $parts = "$line".Split(" ")
    if ($parts.Count -lt 4) { continue }
    $id = $parts[0]; $name = $parts[1]; $image = $parts[2]; $state = $parts[3]
    if ($image -notlike "postgres*") { continue }
    if ($mine | Where-Object { $_ -and ($_.StartsWith($id) -or $id.StartsWith($_)) }) { continue }
    $found += [pscustomobject]@{ Name = $name; Running = ($state -eq "running") }
  }
  return $found
}

function Get-OldScalar([string]$Container, [string]$Sql) {
  # Native tools print notices on stderr; with "Stop" Windows PowerShell 5.1
  # would treat them as fatal. Success is judged by exit codes instead.
  $ErrorActionPreference = "Continue"
  $out = & docker exec $Container sh -c "psql -U `$POSTGRES_USER -d `$POSTGRES_DB -tAc '$Sql'" 2>$null
  if ($LASTEXITCODE -ne 0) { return $null }
  return ("$out").Trim()
}

function Invoke-ImportPrevious {
  # Native tools print notices on stderr; with "Stop" Windows PowerShell 5.1
  # would treat them as fatal. Success is judged by exit codes instead.
  $ErrorActionPreference = "Continue"
  Write-Title "Bring over the data from the previous website"
  Test-DockerInstalled
  if (-not (Test-Path $EnvFile)) { Stop-WithError "Setup has not been run yet. Double-click SETUP.bat first." }
  Start-DockerEngine

  $candidates = @(Find-PreviousSiteDatabase)
  $started = @()
  $usable = @()
  foreach ($c in $candidates) {
    if (-not $c.Running) {
      & docker start $c.Name *> $null
      if ($LASTEXITCODE -ne 0) { continue }
      $started += $c.Name
      Start-Sleep -Seconds 5
    }
    $bookings = Get-OldScalar $c.Name "SELECT COUNT(*) FROM bookings"
    if (-not $bookings) { continue }
    $usable += [pscustomobject]@{
      Name = $c.Name
      Bookings = $bookings
      Orders = Get-OldScalar $c.Name "SELECT COUNT(*) FROM orders"
      Products = Get-OldScalar $c.Name "SELECT COUNT(*) FROM products"
      Treatments = Get-OldScalar $c.Name "SELECT COUNT(*) FROM treatments"
    }
  }

  $target = $null
  try {
    if ($usable.Count -eq 0) { Stop-WithError "No database from the previous website was found in Docker on this computer. Nothing was changed." }
    Write-Host "  Previous website databases found:"
    for ($i = 0; $i -lt $usable.Count; $i++) {
      $u = $usable[$i]
      Write-Host ("   {0,2}. {1}  ({2} bookings, {3} orders, {4} products, {5} services)" -f ($i + 1), $u.Name, $u.Bookings, $u.Orders, $u.Products, $u.Treatments)
    }
    $choice = Read-Host "  Type the number to bring over (or press Enter to cancel)"
    if (-not $choice) { Write-Host "  Cancelled. Nothing was changed."; return }
    $index = 0
    if (-not [int]::TryParse($choice, [ref]$index) -or $index -lt 1 -or $index -gt $usable.Count) { Stop-WithError "That is not one of the listed numbers." }
    $source = $usable[$index - 1].Name

    Write-Host ""
    Write-Host "  This replaces the bookings, orders, products, services, stock and reviews" -ForegroundColor Yellow
    Write-Host "  in THIS installation with the ones from the previous website." -ForegroundColor Yellow
    Write-Host "  This installation's admin sign-in accounts are kept. The previous" -ForegroundColor Yellow
    Write-Host "  website is only read, never changed." -ForegroundColor Yellow
    $confirm = Read-Host "  Type IMPORT to continue"
    if ($confirm -ne "IMPORT") { Write-Host "  Cancelled. Nothing was changed."; return }

    # 1. A copy of the previous website's database, kept with the backups.
    $stamp = Get-Date -Format "yyyy-MM-dd_HHmm"
    $target = Join-Path $BackupRoot "$($stamp)_previous-website"
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    & docker exec $source sh -c "pg_dump -U `$POSTGRES_USER -d `$POSTGRES_DB -Fc --no-owner -f /tmp/bbh-previous.dump"
    if ($LASTEXITCODE -ne 0) { Stop-WithError "The previous website's database could not be read. Nothing was changed." }
    & docker cp "$($source):/tmp/bbh-previous.dump" (Join-Path $target "database.dump")
    $copied = $LASTEXITCODE -eq 0
    & docker exec $source rm -f /tmp/bbh-previous.dump *> $null
    if (-not $copied) { Stop-WithError "The previous website's database could not be copied. Nothing was changed." }
    Write-Good "Copy of the previous website's data saved in backups\$($stamp)_previous-website"
  } finally {
    foreach ($name in $started) { & docker stop $name *> $null }
  }

  # 2. Safety backup of this installation.
  Write-Step "Making a safety backup of this installation first..."
  Invoke-Backup

  # 3. Keep this installation's admin accounts (the previous website signed in
  #    differently and may have none).
  $n = Get-DbNames
  Invoke-Compose exec -T db psql -U $n.User -d $n.Db -v ON_ERROR_STOP=1 -c "COPY (SELECT username, display_name, password_hash, role, studio, is_active, email, password_changed_at FROM admin_users) TO '/tmp/bbh-accounts.tsv'"

  # 4. Load the previous data; the API upgrades it as it starts.
  Restore-DatabaseFile (Join-Path $target "database.dump")
  Invoke-Compose up -d
  $port = Get-WebsitePort
  if (-not (Wait-Healthy $port 300)) { Stop-WithError "The website did not start after the import. The safety backup is in the backups folder; RESTORE.bat puts it back." }

  $sql = "BEGIN; CREATE TEMP TABLE carried (username TEXT, display_name TEXT, password_hash TEXT, role TEXT, studio TEXT, is_active BOOLEAN, email TEXT, password_changed_at TIMESTAMP); " +
    "COPY carried FROM '/tmp/bbh-accounts.tsv'; " +
    "INSERT INTO admin_users (username, display_name, password_hash, role, studio, is_active, email, password_changed_at) " +
    "SELECT username, display_name, password_hash, role, studio, is_active, email, password_changed_at FROM carried " +
    "ON CONFLICT (username) DO UPDATE SET display_name = EXCLUDED.display_name, password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, " +
    "studio = EXCLUDED.studio, is_active = EXCLUDED.is_active, email = EXCLUDED.email, password_changed_at = EXCLUDED.password_changed_at; COMMIT;"
  Invoke-Compose exec -T db psql -U $n.User -d $n.Db -v ON_ERROR_STOP=1 -c $sql
  & docker compose exec -T db rm -f /tmp/bbh-accounts.tsv *> $null
  Write-Good "Admin accounts kept"

  $b = Get-DbScalar "SELECT COUNT(*) FROM bookings"
  $p = Get-DbScalar "SELECT COUNT(*) FROM products"
  $t = Get-DbScalar "SELECT COUNT(*) FROM treatments"
  Write-Good "Previous website's data brought over: $b bookings, $p products, $t services"
  Show-Addresses $port
}

function Invoke-Update {
  Write-Title "Updating Brow Beauty Hub"
  Test-DockerInstalled
  if (-not (Test-Path $EnvFile)) { Stop-WithError "Setup has not been run yet. Double-click SETUP.bat first." }
  Start-DockerEngine

  Write-Step "Backing up first, so the update can be undone..."
  Invoke-Backup

  Write-Step "Rebuilding with the new version..."
  Invoke-Compose build --pull
  Invoke-Compose up -d
  $port = Get-WebsitePort
  if (-not (Wait-Healthy $port 300)) {
    Stop-WithError "The updated version did not start. Your data is safe. Restore the backup just made with RESTORE.bat, or contact your developer."
  }
  $migrations = Get-DbScalar "SELECT COUNT(*) FROM schema_migrations"
  Write-Good "Update complete. Database upgrade steps applied: $migrations"
  Show-Addresses $port
}

function Invoke-Status {
  Write-Title "Brow Beauty Hub status"
  & docker compose ps
  $port = Get-WebsitePort
  Show-Addresses $port
}

switch ($Action) {
  "setup" { Invoke-Setup }
  "start" { Invoke-Start }
  "stop" { Invoke-Stop }
  "backup" { Invoke-Backup }
  "restore" { Invoke-Restore }
  "update" { Invoke-Update }
  "status" { Invoke-Status }
  "import-previous" { Invoke-ImportPrevious }
}
