param(
    [Parameter(Mandatory = $true)]
    [string]$BackupPath
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$apiPath = Join-Path $repoRoot "apps/api"
$manifest = Join-Path $BackupPath "MANIFEST.txt"

if (-not (Test-Path $manifest)) {
    throw "Backup manifest not found: $manifest"
}

Write-Warning "This script imports rows into the configured remote database. Use a newly provisioned EMPTY D1 database; this is not an in-place rollback."
$confirmation = Read-Host "Type RESTORE-TO-EMPTY-D1 to continue"
if ($confirmation -ne "RESTORE-TO-EMPTY-D1") {
    throw "Restore cancelled."
}

# Parent records are imported before dependent records. D1 migrations must be applied first.
$tables = @(
    "auth_users", "follows", "posts", "post_likes", "comments", "sessions",
    "notifications", "bookmarks", "blocks", "mutes", "reports", "rate_limits",
    "media", "conversations", "conversation_members", "messages", "content_reports",
    "feed_inbox", "search_documents", "activity_events"
)

Push-Location $apiPath
try {
    & bunx wrangler whoami
    if ($LASTEXITCODE -ne 0) {
        throw "Cloudflare authentication is required. Run bunx wrangler login first."
    }

    & bun run db:migrate:remote
    if ($LASTEXITCODE -ne 0) {
        throw "Remote migrations failed. Restore was not started."
    }

    foreach ($table in $tables) {
        $file = Join-Path $BackupPath ($table + ".sql")
        if (-not (Test-Path $file)) {
            throw "Missing backup file for table $table. Restore stopped before completion."
        }

        Write-Host "Restoring $table..."
        & bunx wrangler d1 execute social-web-api --remote --file $file
        if ($LASTEXITCODE -ne 0) {
            throw "Restore failed while importing $table. Do not send traffic to this database."
        }
    }
}
finally {
    Pop-Location
}

Write-Host "D1 table restore completed. Verify row counts and application behavior before routing traffic."
Write-Warning "R2 objects were not restored by this script. Search FTS5 is rebuilt from search_documents by migration triggers."
