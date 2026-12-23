$ErrorActionPreference = "Stop"

function Invoke-Checked {
    param(
        [Parameter(Mandatory = $true)][string]$File,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )

    & $File @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed: $File $($Arguments -join ' ')"
    }
}

function Ensure-Queue {
    param([Parameter(Mandatory = $true)][string]$QueueName)

    $listOutput = & bunx wrangler queues list 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        throw "Unable to list Cloudflare Queues. Check that Wrangler is authenticated."
    }

    if (-not $listOutput.Contains($QueueName)) {
        Write-Host "Creating Cloudflare Queue: $QueueName"
        Invoke-Checked "bunx" @("wrangler", "queues", "create", $QueueName)
    }
    else {
        Write-Host "Queue already exists: $QueueName"
    }
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$apiPath = Join-Path $repoRoot "apps/api"
$webPath = Join-Path $repoRoot "apps/web"

Push-Location $apiPath
try {
    Write-Host "Installing API dependencies..."
    Invoke-Checked "bun" @("install", "--frozen-lockfile")

    Write-Host "Checking Cloudflare authentication..."
    try {
        Invoke-Checked "bunx" @("wrangler", "whoami")
    }
    catch {
        throw "Cloudflare authentication is missing. Run 'bunx wrangler login' from apps/api, then run this script again."
    }

    # Wrangler's consumer binding requires its producer Queue to exist first.
    Ensure-Queue "social-web-jobs"
    Ensure-Queue "social-web-jobs-dlq"

    Write-Host "Deploying API once to provision D1, KV, R2 and the Durable Object namespace."
    Invoke-Checked "bun" @("run", "deploy")

    Write-Host "Applying remote D1 migrations..."
    Invoke-Checked "bun" @("run", "db:migrate:remote")

    Write-Host "Redeploying API against the migrated schema..."
    Invoke-Checked "bun" @("run", "deploy")
}
finally {
    Pop-Location
}

Push-Location $webPath
try {
    Write-Host "Installing web dependencies..."
    Invoke-Checked "bun" @("install", "--frozen-lockfile")

    Write-Host "Deploying the web Worker..."
    Invoke-Checked "bun" @("run", "deploy")
}
finally {
    Pop-Location
}

Write-Host "Deployment commands completed."
Write-Host "Verify /api/v1/health, authentication, media thumbnails, Queue jobs, realtime rooms and Cron execution in Cloudflare."
