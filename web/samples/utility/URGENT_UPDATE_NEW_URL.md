# 🚨 URGENT: Update Google Cloud Console with NEW URL

## ⚠️ Your Cloudflare URL Changed!

**Old URL:** `https://experienced-acceptable-nevada-affiliate.trycloudflare.com`  
**NEW URL:** `https://situations-airplane-freeze-breed.trycloudflare.com`

This is why you're getting CORS errors! The deployment JSON still has the old URL.

## ✅ IMMEDIATE FIX - Do These 3 Things:

### 1. Update Deployment JSON in Google Cloud Console

1. **Go to:** https://console.cloud.google.com/apis/library?project=1062056949277
2. **Navigate to:** APIs & Services → Google Workspace Marketplace SDK → HTTP Deployments
3. **Click on:** "corpus meet addon"
4. **Click:** "Edit" or "Update"
5. **Copy this JSON** (from `DEPLOYMENT_JSON_NEW_URL.json`):

```json
{
  "addOns": {
    "common": {
      "name": "corpus meet addon",
      "logoUrl": "https://schoolnewgen.com/kirat/GSUITEplugin.png"
    },
    "meet": {
      "web": {
        "supportsScreenSharing": true,
        "logoUrl": "https://schoolnewgen.com/kirat/GSUITEplugin.png",
        "addOnOrigins": ["https://situations-airplane-freeze-breed.trycloudflare.com"],
        "sidePanelUrl": "https://situations-airplane-freeze-breed.trycloudflare.com",
        "darkModeLogoUrl": "https://schoolnewgen.com/kirat/GSUITEplugin.png"
      }
    },
    "httpOptions": {
      "granularOauthPermissionSupport": "OPT_IN"
    }
  }
}
```

6. **Paste it** into the deployment JSON field
7. **SAVE** (wait for confirmation)

### 2. Update OAuth Client Origins

1. **Go to:** https://console.cloud.google.com/apis/credentials?project=1062056949277
2. **Find:** OAuth 2.0 Client ID (the one ending in `...apps.googleusercontent.com`)
3. **Click on it**
4. **In "Authorized JavaScript origins":**
   - **Remove:** `https://experienced-acceptable-nevada-affiliate.trycloudflare.com`
   - **Add:** `https://situations-airplane-freeze-breed.trycloudflare.com`
5. **In "Authorized redirect URIs":**
   - **Remove:** `https://experienced-acceptable-nevada-affiliate.trycloudflare.com/*`
   - **Add:** `https://situations-airplane-freeze-breed.trycloudflare.com/*`
6. **SAVE**

### 3. Wait 15-30 Minutes

- Google's systems need time to propagate the changes
- After 30 minutes, test again in Google Meet

## 🔍 How to Verify It's Fixed

1. **Open Google Meet** and load your add-on
2. **Open Browser Console** (F12)
3. **Go to Network tab**
4. **Look for:** `connectActiveConference` requests
5. **Check:** Should NOT see CORS errors anymore
6. **If still CORS errors:** Wait longer (up to 1 hour)

## ⚠️ Why This Happens

Cloudflare Tunnel URLs change every time you restart the tunnel. To avoid this:

1. **Use a named tunnel** (requires Cloudflare account, but free)
2. **Or:** Keep the tunnel running and don't restart it
3. **Or:** Use a static domain service

## 📋 Quick Checklist

- [ ] Updated deployment JSON in Google Cloud Console
- [ ] Updated OAuth client origins
- [ ] Updated OAuth client redirect URIs
- [ ] Waited 30 minutes
- [ ] Tested in Google Meet
- [ ] Checked Network tab for CORS errors

## 🎯 After Updating

Once you've updated both:
1. Wait 30 minutes
2. Test in Google Meet
3. Check Network tab - CORS errors should be gone
4. If you still see 404 errors, that's a different issue (API not enabled or Developer Preview required)
















