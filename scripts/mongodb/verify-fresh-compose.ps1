# Run an authenticated fresh-volume Compose bootstrap in an isolated project.
# The live labmesh_mongodb_data volume and the live Compose project are not used.
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 8)
$project = "labmesh-fresh-auth-$suffix"
$testVolume = "labmesh_mongodb_fresh_compose_$suffix"
$testNetwork = "labmesh_fresh_compose_network_$suffix"
$seedContainer = "labmesh-fresh-keyfile-seed-$suffix"
$override = Join-Path ([IO.Path]::GetTempPath()) "$project.yaml"
$keyfile = Join-Path ([IO.Path]::GetTempPath()) "$project.keyfile"
$envNames = @(
  'MONGO_HOST_PORT',
  'MONGO_INITDB_ROOT_USERNAME', 'MONGO_INITDB_ROOT_PASSWORD',
  'MONGO_AUTH_PASSWORD', 'MONGO_REQUEST_PASSWORD', 'MONGO_RESOURCE_PASSWORD',
  'MONGO_SCHEDULER_PASSWORD', 'MONGO_JOB_PASSWORD',
  'MONGO_NOTIFICATION_PASSWORD', 'MONGO_AUDIT_PASSWORD'
)
$oldEnv = @{}
$success = $false
Push-Location -LiteralPath $repoRoot

function Assert-DockerSuccess([string] $message) {
  if ($LASTEXITCODE -ne 0) { throw $message }
}

function New-TestSecret {
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}

foreach ($name in $envNames) {
  $oldEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

try {
  if ($suffix -notmatch '^[a-f0-9]{8}$' -or $testVolume -eq 'labmesh_mongodb_data') {
    throw 'Unexpected disposable resource name; stopped'
  }

  $listener = [System.Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  $listener.Start()
  $testPort = $listener.LocalEndpoint.Port
  $listener.Stop()
  [Environment]::SetEnvironmentVariable('MONGO_HOST_PORT', [string] $testPort, 'Process')
  [Environment]::SetEnvironmentVariable('MONGO_INITDB_ROOT_USERNAME', 'labmesh_fresh_test_admin', 'Process')
  foreach ($name in $envNames | Where-Object { $_.EndsWith('_PASSWORD') }) {
    [Environment]::SetEnvironmentVariable($name, (New-TestSecret), 'Process')
  }

  [IO.File]::WriteAllText($override, "volumes:`n  mongodb_data:`n    name: $testVolume`n    external: true`nnetworks:`n  labmesh_net:`n    name: $testNetwork`n")
  $bytes = New-Object byte[] 756
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [IO.File]::WriteAllText($keyfile, [Convert]::ToBase64String($bytes), [Text.Encoding]::ASCII)

  $composeArgs = @('-p', $project, '-f', 'compose.yaml', '-f', $override)
  docker compose @composeArgs config --quiet
  Assert-DockerSuccess 'Isolated Compose configuration did not parse'
  $configJson = docker compose @composeArgs config --format json
  Assert-DockerSuccess 'Could not inspect isolated Compose configuration'
  $config = $configJson | ConvertFrom-Json
  if ($config.volumes.mongodb_data.name -ne $testVolume -or
      $config.networks.labmesh_net.name -ne $testNetwork -or
      $config.services.mongodb.volumes[0].source -ne 'mongodb_data' -or
      [string] $config.services.mongodb.ports[0].published -ne [string] $testPort) {
    throw 'Compose configuration does not use the disposable volume; stopped'
  }

  docker volume create --name $testVolume --label 'labmesh.disposable=fresh-compose-test' | Out-Null
  Assert-DockerSuccess 'Could not create disposable volume'
  $volumeJson = docker volume inspect $testVolume
  Assert-DockerSuccess 'Could not inspect disposable volume'
  $volume = @($volumeJson | ConvertFrom-Json)[0]
  if ($volume.Name -ne $testVolume -or $volume.Labels.'labmesh.disposable' -ne 'fresh-compose-test') {
    throw 'Disposable volume verification failed; stopped'
  }

  docker run -d --name $seedContainer --label 'labmesh.disposable=fresh-compose-test' `
    --mount "type=volume,source=$testVolume,target=/data/db" `
    --entrypoint sleep mongo:7.0.14 300 | Out-Null
  Assert-DockerSuccess 'Could not start disposable keyfile helper'
  docker cp $keyfile "${seedContainer}:/data/db/keyfile" | Out-Null
  Assert-DockerSuccess 'Could not copy disposable keyfile'
  docker exec $seedContainer chown 999:999 /data/db/keyfile
  Assert-DockerSuccess 'Could not set disposable keyfile ownership'
  docker exec $seedContainer chmod 400 /data/db/keyfile
  Assert-DockerSuccess 'Could not set disposable keyfile permissions'
  docker rm -f $seedContainer | Out-Null
  Assert-DockerSuccess 'Could not stop disposable keyfile helper'

  Write-Host "Starting isolated project $project on port $testPort"
  docker compose @composeArgs up -d mongodb mongodb-init
  Assert-DockerSuccess 'Isolated Compose startup failed'

  $initContainer = "${project}-mongodb-init-1"
  $initFinished = $false
  for ($attempt = 0; $attempt -lt 120; $attempt++) {
    $stateJson = docker inspect --format '{{json .State}}' $initContainer
    Assert-DockerSuccess 'Could not inspect disposable initializer'
    $state = $stateJson | ConvertFrom-Json
    if ($state.Status -eq 'exited') {
      $initFinished = $true
      break
    }
    Start-Sleep -Seconds 1
  }
  docker logs $initContainer
  Assert-DockerSuccess 'Could not read disposable initializer logs'
  if (-not $initFinished -or $state.ExitCode -ne 0) {
    throw 'Disposable fresh-volume bootstrap did not complete successfully'
  }

  node scripts/mongodb/verify-auth.mjs
  Assert-DockerSuccess 'Disposable access-isolation verification failed'

  docker compose @composeArgs down --remove-orphans
  Assert-DockerSuccess 'Could not remove disposable Compose containers'
  $volumeJson = docker volume inspect $testVolume
  Assert-DockerSuccess 'Could not inspect disposable volume before removal'
  $volume = @($volumeJson | ConvertFrom-Json)[0]
  if ($volume.Name -ne $testVolume -or $volume.Labels.'labmesh.disposable' -ne 'fresh-compose-test') {
    throw 'Disposable volume label changed; stopped before removal'
  }
  docker volume rm $testVolume
  Assert-DockerSuccess 'Could not remove disposable volume'
  $success = $true
  Write-Host 'PASS: fresh-volume Compose bootstrap, access isolation, and disposable cleanup'
} catch {
  Write-Warning "Test stopped. Inspect disposable project $project and volume $testVolume before cleanup."
  throw
} finally {
  foreach ($name in $envNames) {
    [Environment]::SetEnvironmentVariable($name, $oldEnv[$name], 'Process')
  }
  if (Test-Path -LiteralPath $keyfile) { Remove-Item -LiteralPath $keyfile }
  if ($success -and (Test-Path -LiteralPath $override)) { Remove-Item -LiteralPath $override }
  Pop-Location
}
