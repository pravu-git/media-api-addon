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

import { meet } from "@googleworkspace/meet-addons/meet.addons";
import { MeetMediaApiClientImpl } from "../internal/meetmediaapiclient_impl";
import { MeetConnectionState } from "../types/enums";
import { MeetStreamTrack } from "../types/mediatypes";
import { MeetSessionStatus } from "../types/meetmediaapiclient";

// Environment variables injected by webpack DefinePlugin
// Declare process for TypeScript (webpack replaces these at build time)
declare const process: {
  env: {
    CLOUD_PROJECT_NUMBER?: string;
    GOOGLE_CLIENT_ID?: string;
    MAIN_STAGE_URL?: string;
    WEBSOCKET_URL?: string;
  };
};

const CLOUD_PROJECT_NUMBER = (process.env.CLOUD_PROJECT_NUMBER as string) || "151989094221";
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID as string) || "151989094221-4cfemfo2mkvmn9n6fo6n8iplu7ns8jv0.apps.googleusercontent.com";
const MAIN_STAGE_URL = (process.env.MAIN_STAGE_URL as string) || "";
const WEBSOCKET_URL = (process.env.WEBSOCKET_URL as string) || "ws://localhost:3000";

// --- Handle Session Changes ---
async function handleSessionChange(status: MeetSessionStatus) {
  let statusString;
  switch (status.connectionState) {
    case MeetConnectionState.WAITING:
      statusString = "WAITING";
      break;
    case MeetConnectionState.JOINED:
      statusString = "JOINED";
      const client = (window as any).client;
      const mediaLayout = client.createMediaLayout({ width: 500, height: 500 });
      const response = await client.applyLayout([{ mediaLayout }]);
      console.log(response);
      break;
    case MeetConnectionState.DISCONNECTED:
      statusString = "DISCONNECTED";
      break;
    default:
      statusString = "UNKNOWN";
      break;
  }

  const el = document.getElementById("session-status");
  if (el) el.textContent = `Session Status: ${statusString}`;
}

// --- Track Management ---
const VIDEO_IDS = [1];
const AUDIO_IDS = [1];

let availableVideoIds = [...VIDEO_IDS];
let availableAudioIds = [...AUDIO_IDS];
const trackIdToElementId = new Map<string, number>();

// --- Recorder & Socket Management ---
// Per-track recorders and sockets
const audioRecorders = new Map<string, MediaRecorder>();
const audioSockets = new Map<string, WebSocket>();



function updateStatus(msg: string, error = false) {
  const div = document.getElementById("status");
  if (div) {
    const p = document.createElement("div");
    p.textContent = msg;
    p.style.color = error ? "red" : "black";
    div.appendChild(p);
    div.scrollTop = div.scrollHeight;
  }
  console.log(msg);
}

// Helper to pick a supported audio mime type for MediaRecorder
function pickAudioMimeType(): string | undefined {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/ogg;codecs=opus",
    "audio/mp4",
    "audio/mpeg",
  ];
  for (const m of candidates) {
    if ((window as any).MediaRecorder && (window as any).MediaRecorder.isTypeSupported?.(m)) {
      return m;
    }
  }
  // Last resort: undefined (let browser pick)
  return undefined;
}

// --- Stream Change Handler ---
function handleStreamChange(meetStreamTracks: MeetStreamTrack[]) {
  const localAvailableVideoIds = new Set(VIDEO_IDS);
  const localAvailableAudioIds = new Set(AUDIO_IDS);

  meetStreamTracks.forEach((meetStreamTrack: MeetStreamTrack) => {
    const { mediaStreamTrack } = meetStreamTrack;

    if (mediaStreamTrack.kind === "video") {
      const elementId = trackIdToElementId.get(mediaStreamTrack.id);
      if (elementId) {
        localAvailableVideoIds.delete(elementId);
        return;
      }

      const mediaStream = new MediaStream();
      mediaStream.addTrack(mediaStreamTrack);

      const videoId = availableVideoIds.pop() ?? 1;
      localAvailableVideoIds.delete(videoId);

      const videoEl = document.getElementById(`video-${videoId}`) as HTMLVideoElement;
      if (videoEl) videoEl.srcObject = mediaStream;

      trackIdToElementId.set(mediaStreamTrack.id, videoId);
    }

    // --- AUDIO HANDLING ---
    else if (mediaStreamTrack.kind === "audio") {
      const elementId = trackIdToElementId.get(mediaStreamTrack.id);
      if (elementId) {
        localAvailableAudioIds.delete(elementId);
        return;
      }

      const mediaStream = new MediaStream();
      mediaStream.addTrack(mediaStreamTrack);

      const audioId = availableAudioIds.pop() ?? 1;
      localAvailableAudioIds.delete(audioId);

      const audioEl = document.getElementById(`audio-${audioId}`) as HTMLAudioElement;
      if (audioEl) audioEl.srcObject = mediaStream;

      trackIdToElementId.set(mediaStreamTrack.id, audioId);

      // ✅ Create dedicated WebSocket per audio track and ensure recorder only starts once socket is open
      try {
        // Create per-track socket (so the backend can distinguish / simplify handling)
        const trackSocket = new WebSocket(`${WEBSOCKET_URL}?trackId=${encodeURIComponent(mediaStreamTrack.id)}`);
        trackSocket.binaryType = "arraybuffer";

        trackSocket.onerror = (err) => {
          console.error(`❌ WebSocket (track ${mediaStreamTrack.id}) error:`, err);
          updateStatus(`❌ Socket error for track ${mediaStreamTrack.id}`, true);
        };

        trackSocket.onclose = () => {
          console.log(`🔌 WebSocket (track ${mediaStreamTrack.id}) closed`);
        };

        trackSocket.onmessage = (ev) => {
          // allow server messages per-track
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === "done") {
              updateStatus(`✅ File saved at ${msg.filePath} (track ${mediaStreamTrack.id})`);
            } else {
              updateStatus(`📩 Server message (track ${mediaStreamTrack.id}): ${ev.data}`);
            }
          } catch {
            updateStatus(`⚠️ Received non-JSON from server for track ${mediaStreamTrack.id}`);
          }
        };

        // prepare recorder but don't start it until socket opens
        const chosenMime = pickAudioMimeType();
        const recorderOptions: MediaRecorderOptions = {};
        if (chosenMime) recorderOptions.mimeType = chosenMime;

        const recorder = new MediaRecorder(mediaStream as MediaStream, recorderOptions);
        audioRecorders.set(mediaStreamTrack.id, recorder);
        audioSockets.set(mediaStreamTrack.id, trackSocket);

        // buffer small amount if the socket isn't open yet (optional)
        const pendingChunks: ArrayBuffer[] = [];

        recorder.ondataavailable = async (event) => {
          if (!event.data || event.data.size === 0) return;
          try {
            const arrayBuffer = await event.data.arrayBuffer();
            // If socket is open, send; otherwise buffer until open
            if (trackSocket.readyState === WebSocket.OPEN) {
              trackSocket.send(arrayBuffer);
            } else {
              pendingChunks.push(arrayBuffer);
            }
          } catch (err) {
            console.error("❌ Failed to process audio chunk:", err);
          }
        };

        recorder.onstop = () => {
          // notify server of stop and close socket
          try {
            if (trackSocket.readyState === WebSocket.OPEN) {
              trackSocket.send(JSON.stringify({ type: "stop", trackId: mediaStreamTrack.id }));
            }
          } catch (err) {
            console.warn("⚠️ Could not notify server of stop:", err);
          }
          console.log(`🛑 Audio recording stopped for track: ${mediaStreamTrack.id}`);
          audioRecorders.delete(mediaStreamTrack.id);
          // close socket after small delay to let server finalize
          setTimeout(() => {
            try {
              if (trackSocket.readyState === WebSocket.OPEN || trackSocket.readyState === WebSocket.CONNECTING) {
                trackSocket.close();
              }
            } catch (e) {
              console.warn("⚠️ Error closing track socket:", e);
            }
          }, 500);
        };

        // When socket opens, send metadata and meeting info, then start recorder and flush any buffered chunks
        trackSocket.onopen = () => {
          console.log(`🔗 WebSocket (track ${mediaStreamTrack.id}) connected`);
          try {
            trackSocket.send(
              JSON.stringify({
                type: "meta",
                trackId: mediaStreamTrack.id,
                mimeType: recorder.mimeType || chosenMime,
                startedAt: Date.now(),
              })
            );

            // Send meetingInfo if available in localStorage
            try {
              const meetingInfoStr = localStorage.getItem("meet_meeting_info");
              if (meetingInfoStr) {
                const meetingInfo = JSON.parse(meetingInfoStr);
                trackSocket.send(
                  JSON.stringify({
                    type: "meetingInfo",
                    meetingInfo,
                    trackId: mediaStreamTrack.id,
                  })
                );
              }
            } catch (e) {
              console.warn("Could not send meetingInfo for track", mediaStreamTrack.id, e);
            }
          } catch (e) {
            console.warn("⚠️ Could not send meta for track", mediaStreamTrack.id, e);
          }

          // Start recorder with 1s timeslice (emit dataavailable every second)
          try {
            recorder.start(1000);
            console.log(`🎤 Started recording for track: ${mediaStreamTrack.id}`);
          } catch (err) {
            console.error("❌ Failed to start recorder:", err);
            updateStatus(`❌ Failed to start recorder for track ${mediaStreamTrack.id}`, true);
          }

          // flush any buffered chunks (that were collected before open)
          if (pendingChunks.length > 0) {
            for (const buf of pendingChunks) {
              if (trackSocket.readyState === WebSocket.OPEN) trackSocket.send(buf);
            }
            pendingChunks.length = 0;
          }
        };
      } catch (error) {
        console.error(
          `❌ Failed to init MediaRecorder/WebSocket for track ${mediaStreamTrack.id}:`,
          error
        );
        updateStatus(`❌ Failed to init streaming for track ${mediaStreamTrack.id}`, true);
      }
    }
  });

  availableVideoIds = [...localAvailableVideoIds];
  availableAudioIds = [...localAvailableAudioIds];
}

// --- Client Creation ---
export function createClient(
  meetingSpaceId: string,
  numberOfVideoStreams: number,
  enableAudioStreams: boolean,
  accessToken: string
) {
  const client = new MeetMediaApiClientImpl({
    meetingSpaceId,
    numberOfVideoStreams,
    enableAudioStreams,
    accessToken,
  });

  (window as any).client = client;
  client.sessionStatus.subscribe(handleSessionChange);
  client.meetStreamTracks.subscribe(handleStreamChange);
  console.log("✅ Media API Client created.");
}

// --- Meeting Controls ---
export async function joinMeeting(): Promise<void> {
  const client = (window as any).client;
  if (!client) return;
  console.log(await client.joinMeeting());
}

export function leaveMeeting() {
  const client = (window as any).client;
  if (!client) return;
  console.log(client.leaveMeeting());

  // Stop all recorders and close all per-track sockets
  for (const [trackId, recorder] of audioRecorders.entries()) {
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch (e) {
      console.warn("⚠️ Error stopping recorder for", trackId, e);
    }
  }
  for (const socket of audioSockets.values()) {
    try {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close();
    } catch (e) {
      console.warn("⚠️ Error closing audio socket", e);
    }
  }

}

// --- Add-on Setup ---
export async function setUpAddon() {
  const session = await meet.addon.createAddonSession({
    cloudProjectNumber: CLOUD_PROJECT_NUMBER,
  });
  const sidePanelClient = await session.createSidePanelClient();
  const meetingInfo = await sidePanelClient.getMeetingInfo();

  localStorage.setItem("meet_meeting_info", JSON.stringify(meetingInfo));
  console.log("📦 Meeting info stored:", meetingInfo);

  return meetingInfo;
}