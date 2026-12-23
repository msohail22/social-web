$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$apiPath = Join-Path $repoRoot "apps/api"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupPath = Join-Path $repoRoot ("backups/d1-" + $timestamp)
New-Item -ItemType Directory -Force -Path $backupPath | Out-Null

# Export the ordinary source tables. The FTS5 virtual table is intentionally excluded:
# restoring search_documents after migrations have been applied rebuilds it through triggers.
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

    foreach ($table in $tables) {
        $output = Join-Path $backupPath ($table + ".sql")
        & bunx wrangler d1 export social-web-api --remote --table $table --no-schema --output $output
        if ($LASTEXITCODE -ne 0) {
            throw "D1 export failed for table $table"
        }
    }
}
finally {
    Pop-Location
}

@(
    "Database: social-web-api"
    "Created: $(Get-Date -Format o)"
    "Tables: $($tables -join ', ')"
    "The search_documents_fts virtual table is excluded; its contents rebuild through D1 triggers when search_documents is restored."
    "This backup does NOT include R2 objects, account configuration, secrets, Analytics Engine data or other Cloudflare resources."
    "Restore only into a newly provisioned empty D1 database after applying this branch's migrations."
) | Set-Content -Path (Join-Path $backupPath "MANIFEST.txt") -Encoding utf8

Write-Host "D1 logical backup saved to $backupPath"
Write-Warning "This backs up D1 rows only. Back up R2 media objects separately before treating it as a complete application backup."
