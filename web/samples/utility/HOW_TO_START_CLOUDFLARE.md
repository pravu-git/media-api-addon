# How to Start Cloudflare Tunnel

## ✅ Quick Start

### Method 1: Use PowerShell Script (Recommended)

```powershell
cd meet-media-api-samples\web\samples
.\start-cloudflare.ps1
```

### Method 2: Manual Command

```powershell
cloudflared tunnel --url http://localhost:8080
```

## 📋 Prerequisites

**IMPORTANT:** Make sure your server is running first!

1. **Start your Node.js server:**
   ```powershell
   cd meet-media-api-samples\web\samples
   node server.js
   ```
   You should see: `Server successfully running on port 8080`

2. **Then start Cloudflare Tunnel** (in a new terminal window):
   ```powershell
   cloudflared tunnel --url http://localhost:8080
   ```

## 🎯 What Happens

1. Cloudflare Tunnel will start
2. A **new window** will open showing your public URL
3. The URL will look like: `https://xxxx-xx-xx-xx-xx.trycloudflare.com`
4. **Copy this URL** - you'll need it for Google Cloud Console

## 📝 Next Steps After Starting

1. **Copy the Cloudflare URL** from the tunnel window
2. **Update Google Cloud Console:**
   - Update deployment JSON with the new URL
   - Add URL to OAuth client authorized origins
3. **Test in Google Meet**

## ⚠️ Important Notes

- **Keep the cloudflared window open** while testing
- **The URL changes** each time you restart the tunnel
- **No credit card or account needed** - completely FREE!
- **No warning page** - works perfectly with Google Meet

## 🔄 If You Need to Restart

1. Stop the current tunnel (Ctrl+C in the cloudflared window)
2. Run the start command again
3. Get the new URL
4. Update Google Cloud Console with the new URL

## 🎯 Current Setup

- **Server:** Should be running on `http://localhost:8080`
- **Cloudflare:** Run `cloudflared tunnel --url http://localhost:8080`
- **Status:** Ready to start!

















