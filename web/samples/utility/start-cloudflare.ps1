# PowerShell script to start Cloudflare Tunnel
# FREE - No credit card or account needed!

Write-Host "========================================" -ForegroundColor Green
Write-Host "  Starting Cloudflare Tunnel" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "This is FREE and requires NO credit card!" -ForegroundColor Cyan
Write-Host ""

# Check if cloudflared is installed
$cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
$cloudflaredPath = "${env:ProgramFiles}\Cloudflare\cloudflared\cloudflared.exe"

if (-not $cloudflared -and -not (Test-Path $cloudflaredPath)) {
    Write-Host "[ERROR] cloudflared is not installed!" -ForegroundColor Red
    Write-Host ""
    Write-Host "Install it with:" -ForegroundColor Yellow
    Write-Host "   winget install --id Cloudflare.cloudflared" -ForegroundColor Cyan
    Write-Host ""
    exit 1
}

# Use the found path or command
if ($cloudflared) {
    $cmd = "cloudflared"
} else {
    $cmd = $cloudflaredPath
}

Write-Host "[INFO] Starting Cloudflare Tunnel..." -ForegroundColor Cyan
Write-Host "   Forwarding: http://localhost:8080" -ForegroundColor Gray
Write-Host ""

# Start cloudflared
Start-Process $cmd -ArgumentList "tunnel", "--url", "http://localhost:8080"

Write-Host "[OK] Cloudflare Tunnel started!" -ForegroundColor Green
Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  IMPORTANT: Check the cloudflared window!" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Your public URL will be displayed in the cloudflared window." -ForegroundColor Cyan
Write-Host "It will look like: https://xxxx-xx-xx-xx-xx.trycloudflare.com" -ForegroundColor Gray
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "   1. Copy the URL from the cloudflared window" -ForegroundColor White
Write-Host "   2. Update Google Cloud Console with this URL" -ForegroundColor White
Write-Host "   3. Test in Google Meet - NO CSP errors!" -ForegroundColor White
Write-Host ""

















