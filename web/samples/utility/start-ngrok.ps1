# PowerShell script to start ngrok with header to bypass free tier warning for Google Meet
# This helps bypass the ngrok warning page that causes CSP violations in Google Meet

Write-Host "Starting ngrok with skip-browser-warning header..." -ForegroundColor Green
Write-Host "This bypasses the ngrok free tier warning page that blocks Google Meet add-ons" -ForegroundColor Yellow
Write-Host ""

# Start ngrok with the skip warning header
ngrok http 8080 --request-header-add "ngrok-skip-browser-warning: true"

















