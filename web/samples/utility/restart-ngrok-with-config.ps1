# PowerShell script to restart ngrok using the config file
# This ensures authtoken and other settings are applied

Write-Host "Restarting ngrok with config..." -ForegroundColor Green
Write-Host ""

# Stop any existing ngrok processes
try {
    Get-Process ngrok -ErrorAction SilentlyContinue | Stop-Process -Force
    Write-Host "[OK] Stopped existing ngrok processes." -ForegroundColor Green
    Start-Sleep -Seconds 2
} catch {
    Write-Host "[INFO] No existing ngrok processes to stop." -ForegroundColor Yellow
}

Write-Host "[INFO] Starting ngrok with config..." -ForegroundColor Cyan
Write-Host "   Config file: $env:APPDATA\ngrok\ngrok.yml" -ForegroundColor Gray
Write-Host ""

# Start ngrok using the config file
# ngrok will automatically use the config file from the default location
Start-Process ngrok -ArgumentList "start", "web" -NoNewWindow

Write-Host "[OK] ngrok started!" -ForegroundColor Green
Write-Host ""
Write-Host "[INFO] Waiting 3 seconds for ngrok to initialize..." -ForegroundColor Yellow
Start-Sleep -Seconds 3

# Get the new URL
try {
    $tunnelsResponse = Invoke-WebRequest -Uri "http://127.0.0.1:4040/api/tunnels" -UseBasicParsing
    $tunnelsJson = $tunnelsResponse.Content | ConvertFrom-Json
    
    if ($tunnelsJson.tunnels -and $tunnelsJson.tunnels.Count -gt 0) {
        $publicUrl = $tunnelsJson.tunnels[0].public_url
        Write-Host "[OK] ngrok is running!" -ForegroundColor Green
        Write-Host "Public URL: $publicUrl" -ForegroundColor Cyan
        Write-Host ""
        Write-Host "[INFO] Next steps:" -ForegroundColor Yellow
        Write-Host "   1. Update Google Cloud Console with this URL: $publicUrl" -ForegroundColor White
        Write-Host "   2. Test in Google Meet - CSP errors should be gone!" -ForegroundColor White
    } else {
        Write-Host "[WARNING] ngrok started but no tunnels found yet." -ForegroundColor Yellow
        Write-Host "   Check the ngrok terminal window for the URL." -ForegroundColor Yellow
    }
} catch {
    Write-Host "[WARNING] Could not get ngrok URL automatically." -ForegroundColor Yellow
    Write-Host "   Check the ngrok terminal window for the URL." -ForegroundColor Yellow
}

















