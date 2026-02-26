# Update Google Cloud Console

## ✅ Step 1: Update Deployment JSON

Copy the updated JSON from `deployment.json` and paste it into Google Cloud Console.

**What changed:**
- `addOnOrigins`: Updated to Cloudflare URL
- `sidePanelUrl`: Updated to Cloudflare URL

## ✅ Step 2: Update OAuth Client Authorized Origins

1. Go to **Google Cloud Console** → **APIs & Services** → **Credentials**
2. Find your **OAuth 2.0 Client ID**
3. Click **Edit**
4. Under **Authorized JavaScript origins**, add:
   ```
   https://conclusion-setup-thru-residential.trycloudflare.com
   ```
5. Under **Authorized redirect URIs**, add:
   ```
   https://conclusion-setup-thru-residential.trycloudflare.com/oauth2callback
   ```
   (If you have an OAuth callback endpoint)

6. Click **Save**

## ✅ Step 3: Deploy the Updated Configuration

1. In Google Cloud Console, go to your **Meet Add-on** project
2. Navigate to **Deployments**
3. Click **Edit** on your current deployment
4. Paste the updated JSON from `deployment.json`
5. Click **Deploy** or **Save**

## ✅ Step 4: Test in Google Meet

1. Open Google Meet
2. Load your add-on
3. Check the browser console
4. **CSP errors should be GONE!** ✅

## 📝 Important Notes

- **Cloudflare Tunnel URL changes** each time you restart the tunnel
- If you restart the tunnel, you'll need to update the URL again
- For production, consider creating a **named Cloudflare Tunnel** with a static URL
- Make sure your server is running on port 8080

## 🔄 If You Need to Restart the Tunnel

1. Stop the current cloudflared window (Ctrl+C)
2. Run: `cloudflared tunnel --url http://localhost:8080`
3. Get the new URL from the output
4. Update both:
   - Deployment JSON
   - OAuth client origins

## 🎯 Current Configuration

- **Cloudflare URL**: `https://conclusion-setup-thru-residential.trycloudflare.com`
- **Server**: Running on `http://localhost:8080`
- **Status**: Ready for testing! ✅

















