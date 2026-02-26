# Google Cloud Console Configuration Checklist

## 🚨 CRITICAL ISSUES FOUND IN YOUR CODE

### 1. **Cloud Project Number Mismatch** ⚠️
Your code uses **TWO different Cloud Project Numbers**:

- **`580197197415`** - Used in:
  - `SIDE_PANEL.html` (line 60)
  - `mainstage.html` (line 21)

- **`151989094221`** - Used in:
  - `script.ts` (line 23)
  - `dist/bundle.js` (compiled from script.ts)

**This mismatch will cause the add-on to fail!** All files must use the SAME project number.

---

## ✅ GOOGLE CLOUD CONSOLE CHECKLIST

### Step 1: Verify Project Number
1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Select your project (or create one if needed)
3. Go to **Project Settings** (☰ Menu → IAM & Admin → Project Settings)
4. Note your **Project Number** (NOT Project ID)
5. **Action Required**: Update ALL files to use this SAME project number:
   - `web/samples/SIDE_PANEL.html`
   - `web/samples/mainstage.html`
   - `web/samples/script.ts` (then rebuild with `npm run build`)

### Step 2: Enable Required APIs
Go to **APIs & Services** → **Library** and enable:

- ✅ **Google Meet Add-ons API**
- ✅ **Google Workspace Marketplace API** (if needed)
- ✅ **Google Cloud Resource Manager API**

### Step 3: OAuth 2.0 Credentials
1. Go to **APIs & Services** → **Credentials**
2. Check if OAuth 2.0 Client ID exists for project `580197197415` or `151989094221`
3. If missing, create one:
   - Click **+ CREATE CREDENTIALS** → **OAuth client ID**
   - Application type: **Web application**
   - Authorized JavaScript origins:
     - `https://undecayed-beneficially-laurence.ngrok-free.dev`
     - `https://*.ngrok-free.app`
     - `https://*.ngrok.io`
   - Authorized redirect URIs:
     - `https://undecayed-beneficially-laurence.ngrok-free.dev`
     - `https://*.ngrok-free.app/oauth2callback`
4. **Note the Client ID** - it should match the format: `PROJECT_NUMBER-xxxxx.apps.googleusercontent.com`

### Step 4: Google Workspace Add-ons Configuration
1. Go to [Google Workspace Marketplace](https://workspace.google.com/marketplace)
2. Or use the [Google Cloud Console Add-ons page](https://console.cloud.google.com/apis/library)
3. Verify your add-on deployment JSON matches:
   ```json
   {
     "addOns": {
       "common": {
         "name": "Corpus App",
         "logoUrl": "https://schoolnewgen.com/kirat/GSUITEplugin.png"
       },
       "meet": {
         "web": {
           "supportsScreenSharing": true,
           "logoUrl": "https://schoolnewgen.com/kirat/GSUITEplugin.png",
           "addOnOrigins": ["https://undecayed-beneficially-laurence.ngrok-free.dev"],
           "sidePanelUrl": "https://undecayed-beneficially-laurence.ngrok-free.dev",
           "darkModeLogoUrl": "https://schoolnewgen.com/kirat/GSUITEplugin.png"
         }
       },
       "httpOptions": {
         "granularOauthPermissionSupport": "OPT_IN"
       }
     }
   }
   ```

### Step 5: Verify Project Number in Deployment
1. In your deployment JSON, ensure the **Cloud Project Number** matches:
   - The project number from Step 1
   - The project number in ALL your code files
2. The deployment should be associated with the correct Google Cloud Project

### Step 6: IAM Permissions
1. Go to **IAM & Admin** → **IAM**
2. Ensure your account has:
   - **Editor** or **Owner** role (for development)
   - Or at minimum: **Service Account User** + **Meet Add-ons API User**

### Step 7: Service Account (if using)
1. Go to **IAM & Admin** → **Service Accounts**
2. If you're using service accounts, ensure:
   - Service account exists
   - Has proper permissions
   - Keys are properly configured

### Step 8: Domain Verification (if required)
1. If deploying to a custom domain, verify domain ownership:
   - Go to **APIs & Services** → **Domain Verification**
   - Follow verification steps

---

## 🔧 CODE FIXES NEEDED

### Fix 1: Standardize Cloud Project Number
**Decide which project number to use** (recommended: `580197197415` since it's in your HTML files)

Then update:
1. `web/samples/script.ts` line 23:
   ```typescript
   const CLOUD_PROJECT_NUMBER = "580197197415"; // Changed from 151989094221
   ```

2. Rebuild the bundle:
   ```bash
   cd web/samples
   npm run build
   ```

### Fix 2: Update OAuth Client ID (if needed)
If you change project numbers, update `script.ts` line 25-26:
```typescript
const GOOGLE_CLIENT_ID = "580197197415-xxxxx.apps.googleusercontent.com";
```
(Get the actual Client ID from Google Cloud Console → Credentials)

---

## 🧪 TESTING CHECKLIST

After fixing the configuration:

1. ✅ Verify all files use the SAME project number
2. ✅ Rebuild bundle.js: `npm run build`
3. ✅ Restart server: `npm start`
4. ✅ Restart ngrok: `ngrok http 8080`
5. ✅ Update deployment JSON with new ngrok URL
6. ✅ Test in Google Meet

---

## 📝 QUICK REFERENCE

**Current Configuration:**
- HTML files use: `580197197415`
- TypeScript uses: `151989094221` ❌
- Deployment URL: `https://undecayed-beneficially-laurence.ngrok-free.dev`

**Recommended Fix:**
- Use `580197197415` everywhere
- Update `script.ts` and rebuild
- Verify in Google Cloud Console that project `580197197415` exists and has APIs enabled

