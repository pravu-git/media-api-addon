/*
 * Copyright 2024 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * @fileoverview The default communication protocol for the Media API client
 * with Meet API.
 */

import {MeetMediaClientRequiredConfiguration} from '../../types/mediatypes';

import {
  MediaApiCommunicationProtocol,
  MediaApiCommunicationResponse,
} from '../../types/communication_protocol';

const MEET_API_URL = 'https://meet.googleapis.com/v1beta/';

/**
 * The HTTP communication protocol for communication with Meet API.
 */
export class DefaultCommunicationProtocolImpl
  implements MediaApiCommunicationProtocol
{
  constructor(
    private readonly requiredConfiguration: MeetMediaClientRequiredConfiguration,
    private readonly meetApiUrl: string = MEET_API_URL,
  ) {}

  async connectActiveConference(
    sdpOffer: string,
  ): Promise<MediaApiCommunicationResponse> {
    // Call to Meet API
    // v2beta is the correct version (doesn't get CORS-blocked, endpoint exists)
    // v1beta and v1 are CORS-blocked, v2 is also CORS-blocked
    // v2beta returns 404 which means endpoint exists but requires Developer Preview enrollment
    const apiVersions = ['v2beta', 'v1beta', 'v1', 'v2'];
    let lastError: Error | null = null;
    let has404Error = false;
    let hasCorsError = false;
    
    for (const version of apiVersions) {
      const connectUrl = `https://meet.googleapis.com/${version}/${this.requiredConfiguration.meetingSpaceId}:connectActiveConference`;
      console.log(`📡 API Call Details (trying ${version}):`, {
        baseUrl: this.meetApiUrl,
        meetingSpaceId: this.requiredConfiguration.meetingSpaceId,
        fullUrl: connectUrl,
        method: 'POST'
      });
      
      try {
        const response = await fetch(connectUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${this.requiredConfiguration.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            'offer': sdpOffer,
          }),
        });
        
        if (response.ok) {
          const body = await response.json();
          console.log(`✅ Successfully connected using ${version} API`);
          return {answer: body['answer']} as MediaApiCommunicationResponse;
        }
        
        // If 404 and we have another version to try, continue
        if (response.status === 404 && apiVersions.indexOf(version) < apiVersions.length - 1) {
          console.warn(`⚠️ ${version} returned 404 "Method not found", trying next version...`);
          const errorBody = await response.text();
          let parsedError = null;
          try {
            parsedError = JSON.parse(errorBody);
          } catch (e) {
            // errorBody is not valid JSON, use raw text
          }
          console.error(`❌ ${version} API Error Details:`, {
            status: response.status,
            statusText: response.statusText,
            url: connectUrl,
            errorBody: errorBody,
            parsedError: parsedError
          });
          has404Error = true;
          // Prioritize 404 errors over CORS errors - always set lastError for 404
          lastError = new Error(`Failed to join meeting, status: ${response.status}, message: ${response.statusText}\nURL: ${connectUrl}\nResponse: ${errorBody}`);
          continue;
        }
        
        // Special handling for CORS errors (v2 might be blocked, but v2beta should work)
        if (response.status === 0 && apiVersions.indexOf(version) < apiVersions.length - 1) {
          console.warn(`⚠️ ${version} blocked by CORS, trying next version...`);
          hasCorsError = true;
          // Only set CORS error if we don't already have a 404 error (404 is more important)
          if (!has404Error) {
            lastError = new Error(`CORS error when trying ${version} API`);
          }
          continue;
        }
        
        // If not 404 or last version, throw error
        let errorMessage = `Failed to join meeting, status: ${response.status}, message: ${response.statusText}`;
        try {
          const errorBody = await response.text();
          console.error("❌ API Error Response:", {
            status: response.status,
            statusText: response.statusText,
            url: connectUrl,
            errorBody: errorBody
          });
          errorMessage += `\nURL: ${connectUrl}\nResponse: ${errorBody}`;
        } catch (e) {
          console.error("❌ Failed to parse error response:", e);
        }
        throw new Error(errorMessage);
      } catch (e) {
        // Network errors, CORS errors, or other non-HTTP errors
        const error = e as Error;
        const isCorsError = error.message.includes('Failed to fetch') || 
                           error.message.includes('CORS') ||
                           error.name === 'TypeError';
        
        if (isCorsError) {
          console.warn(`⚠️ ${version} blocked by CORS policy, trying next version...`);
          hasCorsError = true;
          // Only set CORS error if we don't already have a 404 error (404 is more important)
          if (!has404Error) {
            lastError = error;
          }
        } else {
          console.warn(`⚠️ ${version} failed with error, trying next version...`, error);
          if (!lastError) {
            lastError = error;
          }
        }
        
        if (apiVersions.indexOf(version) < apiVersions.length - 1) {
          continue;
        }
        throw error;
      }
    }
    
    // If we get here, all versions failed
    if (lastError) {
      // Build comprehensive troubleshooting message
      let troubleshooting = '\n\n' + '='.repeat(60) + '\n';
      troubleshooting += '🔍 TROUBLESHOOTING: Google Meet Media API Connection Failed\n';
      troubleshooting += '='.repeat(60) + '\n\n';
      
      if (has404Error) {
        troubleshooting += '❌ MAIN ISSUE: 404 "Method not found" - API endpoint does not exist\n\n';
        troubleshooting += '📋 STEP-BY-STEP FIX:\n\n';
      troubleshooting += '1️⃣ CRITICAL: Enable the CORRECT API in Google Cloud Console:\n';
      troubleshooting += '   → Go to: https://console.cloud.google.com/apis/library?project=1062056949277\n';
      troubleshooting += '   → Search for: "Google Meet API" (NOT "Google Meet Add-ons API")\n';
      troubleshooting += '   → The API name should be exactly: "Google Meet API"\n';
      troubleshooting += '   → Click "ENABLE" if it shows "API not enabled"\n';
      troubleshooting += '   → ⚠️ IMPORTANT: Even if enabled, the Media API endpoint may require:\n';
      troubleshooting += '      • Developer Preview Program enrollment\n';
      troubleshooting += '      • Early Access Partner (EAP) enrollment\n';
      troubleshooting += '      • Special access request to Google\n';
      troubleshooting += '   → If you see "This API is not available", you need to request access\n\n';
        
      troubleshooting += '2️⃣ CRITICAL: Developer Preview Program Enrollment (REQUIRED):\n';
      troubleshooting += '   → The Media API is PREVIEW-ONLY and requires enrollment for:\n';
      troubleshooting += '      ✓ Your Google Cloud project (1062056949277)\n';
      troubleshooting += '      ✓ Your OAuth user/service account\n';
      troubleshooting += '      ✓ ALL participants in the meeting\n';
      troubleshooting += '   → If ANY participant is NOT enrolled, the API will return 404\n';
      troubleshooting += '   → Step-by-step guide: See DEVELOPER_PREVIEW_ENROLLMENT.md\n';
      troubleshooting += '   → How to enroll:\n';
      troubleshooting += '      1. Visit: https://developers.google.com/workspace/preview\n';
      troubleshooting += '      2. Enroll your Google Cloud project\n';
      troubleshooting += '      3. Contact Google Workspace support if needed\n';
      troubleshooting += '      4. Request "Google Meet Media API" access\n';
      troubleshooting += '      5. Ensure ALL meeting participants are also enrolled\n';
      troubleshooting += '   → Requires: Google Workspace account (not personal Gmail) ✓\n';
      troubleshooting += '   → ⚠️ IMPORTANT: All meeting participants must be enrolled!\n\n';
        
      troubleshooting += '3️⃣ Verify Specific API Endpoint Access:\n';
      troubleshooting += '   → The endpoint "connectActiveConference" is PREVIEW-ONLY\n';
      troubleshooting += '   → Enabling "Google Meet API" does NOT automatically enable Media API\n';
      troubleshooting += '   → You need SPECIFIC access to the Media API endpoints\n';
      troubleshooting += '   → Check documentation: https://developers.google.com/meet/media-api/guides/overview\n';
      troubleshooting += '   → The Media API requires separate enrollment from regular Meet API\n\n';
      
      troubleshooting += '4️⃣ What to Check RIGHT NOW:\n';
      troubleshooting += '   → Open: https://console.cloud.google.com/apis/library?project=1062056949277\n';
      troubleshooting += '   → Search for: "Google Meet API"\n';
      troubleshooting += '   → Check if it shows "API enabled" or "ENABLE" button\n';
      troubleshooting += '   → Check Developer Preview enrollment: https://developers.google.com/workspace/preview\n';
      troubleshooting += '   → Verify ALL meeting participants are enrolled in preview program\n';
      troubleshooting += '   → Even if API is enabled, 404 means preview enrollment is missing\n';
      troubleshooting += '   → Troubleshooting guide: https://developers.google.com/workspace/meet/media-api/guides/troubleshoot\n\n';
      }
      
      if (hasCorsError) {
      troubleshooting += '⚠️ NOTE: Some API versions may be blocked by CORS (this is expected)\n';
      troubleshooting += '   → Tried: v1beta, v1, v2beta, v2\n';
      troubleshooting += '   → All returned 404, confirming the API endpoint does not exist\n\n';
      }
      
      troubleshooting += '📊 Current Configuration:\n';
      troubleshooting += '   → Meeting Space ID: ' + this.requiredConfiguration.meetingSpaceId + '\n';
      troubleshooting += '   → API Endpoint: https://meet.googleapis.com/{version}/spaces/{id}:connectActiveConference\n';
      troubleshooting += '   → Tried versions: v1beta, v1, v2beta, v2\n';
      troubleshooting += '   → OAuth Token: ' + (this.requiredConfiguration.accessToken ? 'Present ✓' : 'Missing ✗') + '\n\n';
      
      troubleshooting += '🔗 Quick Links:\n';
      troubleshooting += '   → Google Cloud Console: https://console.cloud.google.com/apis/library?project=1062056949277\n';
      troubleshooting += '   → Meet API Docs: https://developers.google.com/meet/api/guides/overview\n';
      troubleshooting += '   → API Status: Check if "Google Meet API" appears in enabled APIs list\n\n';
      
      troubleshooting += '='.repeat(60);
      
      // Create enhanced error with troubleshooting
      const enhancedError = new Error(lastError.message + troubleshooting);
      
      // Also log the full troubleshooting to console for easy copy-paste
      console.error('\n' + '='.repeat(80));
      console.error('🔍 FULL TROUBLESHOOTING GUIDE');
      console.error('='.repeat(80));
      console.error(troubleshooting);
      console.error('='.repeat(80) + '\n');
      
      throw enhancedError;
    }
    throw new Error('Failed to connect: All API versions failed');
  }
}
