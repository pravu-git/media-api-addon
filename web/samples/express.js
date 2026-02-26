/**
 * Express + WebSocket Server for Google Meet Audio Recording & Transcription
 *
 * This server handles:
 * - WebSocket connections for real-time audio streaming from Meet add-on
 * - Audio file processing (decode, noise detection, transcription)
 * - Whisper-based offline transcription
 * - AWS Bedrock (Claude) or local summarization
 * - MongoDB storage (per-user databases)
 *
 * Usage:
 *   npm install
 *   npm run build  # Rebuild bundle.js with env vars
 *   node express.js
 *
 * Requirements:
 *   - ffmpeg (for audio decoding)
 *   - whisper-ctranslate2 or openai-whisper (for transcription)
 *   - MongoDB connection (for storing summaries)
 *   - AWS credentials (optional, for Bedrock summarization)
 *
 * Environment Variables (.env in root f1 folder):
 *   - MONGO_URI / MONGO_URL / MONGODB_URI: MongoDB connection string
 *   - MONGO_DB_NAME: Database name for token lookup (default: unified_workspace)
 *   - AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: AWS credentials for Bedrock
 *   - BEDROCK_MODEL_ID: Bedrock model ID (e.g., anthropic.claude-3-5-sonnet-20240620-v1:0)
 *   - CLOUD_PROJECT_NUMBER, GOOGLE_CLIENT_ID, MAIN_STAGE_URL, WEBSOCKET_URL: Client config
 */

// ============================================================================
// IMPORTS & SETUP
// ============================================================================

const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { exec } = require('child_process');
const { promisify } = require('util');

const express = require('express');
const WebSocket = require('ws');
const ffmpeg = require('fluent-ffmpeg');
const { MongoClient } = require('mongodb');
const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');

require('dotenv').config({ path: path.join(__dirname, '../../../.env') });
const execAsync = promisify(exec);

// ============================================================================
// CONFIGURATION
// ============================================================================

const PORT = process.env.PORT || 3000;
const RECORDINGS_DIR = path.join(__dirname, 'recordings');
const TRANSCRIPTS_DIR = path.join(__dirname, 'transcripts');

// MongoDB Configuration
const MONGO_URI = process.env.MONGO_URI || process.env.MONGO_URL || process.env.MONGODB_URI || null;
const MONGO_DB_NAME = process.env.MONGO_DB_NAME || 'unified_workspace';
const MONGO_COLLECTION_NAME = 'meet_summaries';

// AWS Bedrock Configuration (optional, for summarization)
const BEDROCK_MODEL_ID = process.env.BEDROCK_MODEL_ID || 'anthropic.claude-3-5-sonnet-20240620-v1:0';
let AWS_REGION = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1';

if (AWS_REGION === 'global' || !AWS_REGION.match(/^[a-z0-9-]+$/)) {
  console.warn(`Invalid AWS_REGION "${AWS_REGION}", defaulting to "us-east-1"`);
  AWS_REGION = 'us-east-1';
}

const bedrockClient = new BedrockRuntimeClient({ region: AWS_REGION });

fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
fs.mkdirSync(TRANSCRIPTS_DIR, { recursive: true });

// ============================================================================
// MONGODB FUNCTIONS
// ============================================================================

let _mongoClient = null;

/**
 * Get MongoDB client using URI from .env
 * Lazy initialization - reuses a single connection for all database operations
 */
async function _getMongoClient() {
  if (!MONGO_URI) {
    console.error('MONGO_URI not found in .env file');
    return null;
  }
  try {
    if (_mongoClient === null) {
      _mongoClient = new MongoClient(MONGO_URI);
      await _mongoClient.connect();
      console.log('Connected to MongoDB');
    }
    return _mongoClient;
  } catch (err) {
    console.error('Failed to connect to MongoDB:', err.message);
    return null;
  }
}

/**
 * Resolve user_id from unified_token
 * Searches user_authenticate_token collection in unified_workspace database
 * Falls back to using token directly as user_id if not found
 */
async function fetchUseridToken(unifiedToken) {
  if (!unifiedToken) return null;
  
  const client = await _getMongoClient();
  if (!client) {
    console.warn('MongoDB connection failed; using unified_token as user_id');
    return unifiedToken;
  }
  
  try {
    const db = client.db(MONGO_DB_NAME);
    const authEntry = await db.collection('user_authenticate_token').findOne({
      tool_token: unifiedToken,
      tool_name: 'unified'
    });
    
    return authEntry?.user_id || unifiedToken;
  } catch (err) {
    console.error('Error fetching user_id from token:', err.message);
    return unifiedToken;
  }
}

/**
 * Resolve user_id from email address
 * Searches users collection in unified_workspace database
 * Returns user_id if found, null otherwise
 */
async function fetchUserIdFromEmail(email) {
  if (!email) return null;
  
  const client = await _getMongoClient();
  if (!client) {
    console.warn('MongoDB connection failed; cannot resolve user_id from email');
    return null;
  }
  
  try {
    const db = client.db(MONGO_DB_NAME);
    const userEntry = await db.collection('users').findOne({
      email: email.toLowerCase().trim()
    });
    
    if (userEntry?.user_id) {
      console.log(`Resolved user_id: ${userEntry.user_id} from email: ${email}`);
      return userEntry.user_id;
    }
    
    console.log(`User not found for email: ${email}`);
    return null;
  } catch (err) {
    console.error('Error fetching user_id from email:', err.message);
    return null;
  }
}

/**
 * Get MongoDB collection for storing data in user-specific database
 * Uses per-user database structure: database name = userId, collection = collectionName
 */
async function getMongoCollection(userId, collectionName = MONGO_COLLECTION_NAME) {
  if (!userId) {
    console.error('getMongoCollection: userId is required');
    return null;
  }
  
  const client = await _getMongoClient();
  if (!client) return null;
  
  return client.db(userId).collection(collectionName);
}

// ============================================================================
// AUDIO PROCESSING FUNCTIONS
// ============================================================================

/**
 * Extract file extension from MIME type
 */
function extFromMime(mime) {
  if (!mime) return 'webm';
  const m = mime.toLowerCase();
  if (m.includes('webm')) return 'webm';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mp4') || m.includes('mp4v') || m.includes('mpeg')) return 'mp4';
  if (m.includes('mpeg')) return 'mp3';
  return 'webm';
}

/**
 * Check if audio file has meaningful content (not just noise/silence)
 * Uses RMS/dB detection: if avg dB < -60, treat as silent/noise
 */
async function hasMeaningfulAudio(audioFilePath) {
  try {
    const normalizedPath = path.normalize(audioFilePath).replace(/\\/g, '/');
    const command = `ffmpeg -i "${normalizedPath}" -af "astats=metadata=1:reset=1" -f null - 2>&1`;
    
    const { stdout, stderr } = await execAsync(command, { maxBuffer: 2 * 1024 * 1024 });
    const output = (stdout || stderr || '').toString();
    
    const rmsMatch = output.match(/RMS level[^:]*:\s*(-?\d+\.?\d*)\s*dB/i);
    
    if (rmsMatch) {
      const rmsDb = parseFloat(rmsMatch[1]);
      if (rmsDb < -60) {
        console.log(`Audio file is silent/noise (RMS: ${rmsDb}dB < -60dB): ${path.basename(audioFilePath)}`);
        return false;
      }
      return true;
    }
    
    // Fallback: check file size (very small = likely empty)
    try {
      const stats = fs.statSync(audioFilePath);
      if (stats.size < 10240) {
        console.log(`Audio file is very small (${stats.size} bytes), likely noise: ${path.basename(audioFilePath)}`);
        return false;
      }
    } catch (statErr) {
      // Ignore stat errors
    }
    
    return true;
  } catch (err) {
    return true;
  }
}

/**
 * Decode audio to temporary file in system temp directory
 * Uses temp files that get cleaned up after processing
 */
function decodeAudioToTempFile(inputPath, options = {}) {
  return new Promise((resolve, reject) => {
    const {
      outputFormat = 'wav',
      audioCodec = 'pcm_s16le',
      sampleRate = 16000,
      channels = 1,
    } = options;

    const tempFile = path.join(os.tmpdir(), `whisper-${Date.now()}-${Math.random().toString(36).substring(7)}.wav`);

    console.log(`Decoding ${path.basename(inputPath)} to temporary file for transcription...`);

    ffmpeg(inputPath)
      .audioCodec(audioCodec)
      .audioFrequency(sampleRate)
      .audioChannels(channels)
      .format(outputFormat)
      .output(tempFile)
      .on('start', (commandLine) => {
        console.log('FFmpeg decode command: ' + commandLine);
      })
      .on('progress', (progress) => {
        if (progress.percent) {
          console.log(`   Decoding: ${Math.round(progress.percent)}% done`);
        }
      })
      .on('end', () => {
        console.log(`Decoded to temporary file: ${path.basename(tempFile)}`);
        resolve(tempFile);
      })
      .on('error', (err, stdout, stderr) => {
        console.error('FFmpeg decode error:', err.message);
        if (stderr) console.error('   FFmpeg stderr:', stderr);
        err.stderr = stderr;
        reject(err);
      })
      .run();
  });
}

// ============================================================================
// TRANSCRIPTION FUNCTIONS
// ============================================================================

/**
 * Transcribe audio using offline Whisper AI
 * Tries whisper-ctranslate2 first, falls back to openai-whisper
 */
async function transcribeWithWhisper(tempAudioFilePath) {
  let tempJsonPath = null;
  
  try {
    console.log(`Starting Whisper transcription for: ${path.basename(tempAudioFilePath)}`);

    const normalizedAudioPath = path.normalize(tempAudioFilePath).replace(/\\/g, '/');
    const tempDir = path.dirname(tempAudioFilePath);
    const baseName = path.basename(tempAudioFilePath, path.extname(tempAudioFilePath));

    const tryLoadTranscriptJson = () => {
      const candidates = [
        path.join(tempDir, `${baseName}.json`),
        path.join(tempDir, `${baseName}.en.json`)
      ];

      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }

      try {
        const files = fs.readdirSync(tempDir).filter((f) => f.toLowerCase().endsWith('.json'));
        if (files.length === 0) {
          return null;
        }

        const preferred = files.find((f) => f.includes(baseName)) || files[0];
        return path.join(tempDir, preferred);
      } catch (e) {
        return null;
      }
    };
    
    // Try whisper-ctranslate2 first (faster, offline)
    let whisperCommand = 'whisper-ctranslate2';
    let command = `${whisperCommand} "${normalizedAudioPath}" --output_dir "${tempDir}" --output_format json --language en --model base`;
    
    try {
      await execAsync(command);
      console.log('Whisper transcription completed');
      
      tempJsonPath = tryLoadTranscriptJson();
      if (tempJsonPath) {
        const transcriptData = JSON.parse(fs.readFileSync(tempJsonPath, 'utf-8'));
        try {
          fs.unlinkSync(tempJsonPath);
        } catch (_) {
          // ignore cleanup error
        }
        return {
          text: transcriptData.text || '',
          segments: transcriptData.segments || []
        };
      }
    } catch (whisperError) {
      console.log('whisper-ctranslate2 not found, trying openai-whisper...');
      
      // Fallback to openai-whisper
      whisperCommand = 'whisper';
      command = `whisper "${normalizedAudioPath}" --output_dir "${tempDir}" --output_format json --language en --model base`;
      
      try {
        await execAsync(command);
        console.log('Whisper transcription completed');

        tempJsonPath = tryLoadTranscriptJson();
        if (tempJsonPath) {
          const transcriptData = JSON.parse(fs.readFileSync(tempJsonPath, 'utf-8'));
          try {
            fs.unlinkSync(tempJsonPath);
          } catch (_) {
            // ignore cleanup error
          }
          return {
            text: transcriptData.text || '',
            segments: transcriptData.segments || []
          };
        }
      } catch (openaiWhisperError) {
        throw new Error('Whisper not found. Please install: pip install whisper-ctranslate2 or pip install openai-whisper');
      }
    }
    
    throw new Error('Could not find transcript JSON file after Whisper processing');
  } catch (error) {
    if (tempJsonPath && fs.existsSync(tempJsonPath)) {
      try {
        fs.unlinkSync(tempJsonPath);
      } catch (unlinkErr) {
        // Ignore cleanup errors
      }
    }
    console.error('Error transcribing with Whisper:', error.message);
    throw error;
  }
}

// ============================================================================
// SUMMARY GENERATION FUNCTIONS
// ============================================================================

/**
 * Generate a structured summary from transcript text using local heuristics
 * Fallback when Bedrock is not available or fails
 */
function generateLocalSummary(transcriptText) {
  if (!transcriptText || transcriptText.trim().length === 0) {
    return 'No transcript available for summarization.';
  }

  const cleanText = transcriptText.replace(/\s+/g, ' ').trim();
  const sentences = cleanText.split(/(?<=[.!?])\s+/).filter(s => s && s.trim().length > 10);

  if (sentences.length === 0) {
    return cleanText;
  }

  const lowerSentences = sentences.map(s => s.toLowerCase());

  const pickSentences = (keywords, limit = 3) => {
    const picked = [];
    for (let i = 0; i < sentences.length && picked.length < limit; i++) {
      const s = lowerSentences[i];
      if (keywords.some(k => s.includes(k))) {
        picked.push(sentences[i].trim());
      }
    }
    return picked;
  };

  const goalSentences = pickSentences([
    'goal', 'purpose', 'what we are doing', 'this meeting is to', 'we are planning to', 'we plan to', 'we want to'
  ], 2);

  const techSentences = pickSentences([
    'server', 'api', 'database', 'ffmpeg', 'whisper', 'sdk', 'client', 'backend',
    'frontend', 'recording', 'audio', 'video', 'pipeline', 'transcrib', 'summary'
  ], 4);

  const decisionSentences = pickSentences([
    'we decided', 'we have decided', 'we will use', 'we will go with', 'we agreed', 'decision'
  ], 3);

  const actionSentences = pickSentences([
    'action item', 'todo', 'we need to', 'we will', 'i will', 'you will', 'next step', 'the next step'
  ], 5);

  const blockerSentences = pickSentences([
    'blocked', 'blocker', 'issue', 'problem', 'not able to', 'cannot', 'does not work',
    'does not support', 'not done yet', 'pending', 'risk', 'not sure'
  ], 4);

  const sectionText = (label, items, fallback) => {
    if (items.length === 0) return `${label}: ${fallback}`;
    return `${label}:\n- ${items.join('\n- ')}`;
  };

  const summaryParts = [
    sectionText('Goal / Purpose', goalSentences, 'Unclear'),
    sectionText('Key Technical Topics', techSentences, 'Unclear'),
    sectionText('Decisions Made', decisionSentences, 'None explicitly stated'),
    sectionText('Action Items', actionSentences, 'None explicitly stated'),
    sectionText('Blockers / Risks', blockerSentences, 'None explicitly stated'),
  ];

  return summaryParts.join('\n\n');
}

/**
 * Call AWS Bedrock (Claude) for text completion
 * Uses AWS SDK v3 for automatic signature handling
 */
async function bedrockTextCompletion(prompt, maxTokens = 1024, temperature = 0.3) {
  const input = {
    modelId: BEDROCK_MODEL_ID,
    contentType: 'application/json',
    accept: 'application/json',
    body: JSON.stringify({
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: maxTokens,
      temperature,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: prompt
            }
          ]
        }
      ]
    })
  };

  const command = new InvokeModelCommand(input);
  const response = await bedrockClient.send(command);
  
  const responseBody = JSON.parse(new TextDecoder().decode(response.body));
  const chunks = [];
  if (Array.isArray(responseBody.content)) {
    for (const block of responseBody.content) {
      if (block && block.type === 'text' && typeof block.text === 'string') {
        chunks.push(block.text);
      }
    }
  }
  return chunks.join('').trim();
}

/**
 * Generate structured summary from transcript
 * Tries Bedrock (Claude) first, falls back to local heuristic summary
 */
async function generateSummary(transcriptText) {
  try {
    console.log('Attempting to generate summary via Bedrock (Claude)...');
    const prompt = `
You are summarizing a technical meeting transcript.

Produce a structured summary with the following sections:
- Goal / Purpose
- Key Technical Topics
- Decisions Made
- Action Items (with owner if mentioned)
- Blockers / Risks

Rules:
- Do NOT quote sentences verbatim
- Rewrite in clear, concise language
- If something is unclear, say "Unclear"
- Keep it factual and avoid speculation

Transcript:
<<<TRANSCRIPT>>>
${transcriptText}
<<<END>>>
`;
    const summary = await bedrockTextCompletion(prompt, 1024, 0.3);
    if (summary && summary.trim().length > 0) {
      console.log('Summary generated via Bedrock.');
      return summary.trim();
    }
    console.warn('Bedrock returned empty summary; falling back to local summary.');
    return generateLocalSummary(transcriptText);
  } catch (err) {
    console.error('Bedrock summarization failed, falling back to local summary:', err.message);
    return generateLocalSummary(transcriptText);
  }
}

// ============================================================================
// MAIN PROCESSING PIPELINE
// ============================================================================

/**
 * Process audio file: decode, transcribe, generate summary, and store in MongoDB
 *
 * Pipeline:
 *   1. Decode raw audio → temporary file
 *   2. Transcribe using Whisper → get transcript
 *   3. Save transcript to transcripts folder
 *   4. Clean up temp audio file
 *   5. Generate summary (Bedrock or local)
 *   6. Resolve user_id from recording initiator email
 *   7. Store in MongoDB (per-user database)
 */
async function processAndStoreTranscript(rawFilePath, trackId, meetingInfo) {
  let tempAudioFile = null;
  
  try {
    console.log(`Starting processing for track ${trackId}...`);
    
    // Step 1: Decode audio to temporary file
    tempAudioFile = await decodeAudioToTempFile(rawFilePath, {
      outputFormat: 'wav',
      audioCodec: 'pcm_s16le',
      sampleRate: 16000,
      channels: 1
    });
    console.log(`Audio decoded to temporary file for track ${trackId}`);
    
    // Step 2: Transcribe using offline Whisper
    const result = await transcribeWithWhisper(tempAudioFile);
    console.log(`Transcription completed for track ${trackId}`);
    
    // Step 3: Extract meeting information
    const meetingId = meetingInfo?.meetingId || trackId;
    // Use a filesystem-safe meeting identifier for filenames only
    const safeMeetingId = String(meetingId).replace(/[^a-zA-Z0-9-_]/g, '_');
    const meetingTitle = meetingInfo?.meetingTitle || meetingInfo?.meetingCode || 'Untitled Meeting';
    const startTime = meetingInfo?.startTime || new Date().toISOString();
    
    // Step 4: Save transcript to transcripts folder as JSON
    const transcriptFilename = `${safeMeetingId}-${Date.now()}.json`;
    const transcriptFilePath = path.join(TRANSCRIPTS_DIR, transcriptFilename);
    
    const transcriptData = {
      meetingId,
      meetingTitle,
      startTime,
      transcriptTime: new Date().toISOString(),
      text: result.text,
      segments: result.segments || [],
      trackId
    };
    
    fs.writeFileSync(transcriptFilePath, JSON.stringify(transcriptData, null, 2), 'utf8');
    console.log(`Transcript saved to: ${transcriptFilename}`);
    
    // Step 5: Clean up temp audio file
    if (tempAudioFile && fs.existsSync(tempAudioFile)) {
      fs.unlinkSync(tempAudioFile);
      console.log(`Cleaned up temporary audio file for track ${trackId}`);
    }
    
    // Step 6: Generate structured summary
    const summary = await generateSummary(result.text);
    
    // Step 7: Set end time for meeting
    const endTime = new Date().toISOString();
    
    // Step 8: Resolve user_id from recording initiator's email
    let userId = null;
    let recordingInitiatorEmail = null;
    
    recordingInitiatorEmail = 
      meetingInfo?.recordingInitiatorEmail ||
      meetingInfo?.userEmail ||
      meetingInfo?.initiatorEmail ||
      meetingInfo?.user?.email ||
      meetingInfo?.user?.emailAddress ||
      (meetingInfo?.user && typeof meetingInfo.user === 'string' ? meetingInfo.user : null);
    
    // If email not found in direct fields, try to get from participants
    if (!recordingInitiatorEmail && Array.isArray(meetingInfo?.participants)) {
      for (const participant of meetingInfo.participants) {
        if (participant && typeof participant === 'object') {
          const email = participant.email || participant.mail || participant.address || 
                        participant.signedInUser?.email || participant.user?.email;
          if (email) {
            recordingInitiatorEmail = email;
            break;
          }
        } else if (typeof participant === 'string' && participant.includes('@')) {
          recordingInitiatorEmail = participant;
          break;
        }
      }
    }
    
    // Resolve user_id from email
    if (recordingInitiatorEmail) {
      console.log(`Attempting to resolve user_id from recording initiator email: ${recordingInitiatorEmail}`);
      userId = await fetchUserIdFromEmail(recordingInitiatorEmail);
      if (userId) {
        console.log(`Successfully resolved user_id: ${userId} from email: ${recordingInitiatorEmail}`);
      } else {
        console.log(`Could not resolve user_id from email: ${recordingInitiatorEmail}`);
      }
    } else {
      console.log(`No recording initiator email found in meetingInfo`);
    }
    
    // Fallback: Try unified_token if email-based resolution failed
    if (!userId && (meetingInfo?.unifiedToken || meetingInfo?.token)) {
      console.log('Email-based user_id resolution failed; falling back to unified_token');
      const token = meetingInfo.unifiedToken || meetingInfo.token;
      userId = await fetchUseridToken(token);
      if (userId) {
        console.log(`Resolved user_id from unified_token: ${userId}`);
      }
    }

    // Step 9: Store in MongoDB (per-user database: database name = userId)
    if (userId) {
      const client = await _getMongoClient();
      if (client) {
        try {
          // Fetch attendees from calendar collection in initiator's userId database
          let participantEmails = [];
          const initiatorDb = client.db(userId);
          const calendarCollection = initiatorDb.collection('calendar');
          
          // Try to find calendar document matching this meeting
          // Match by meetingId or startTime if available
          let calendarDoc = null;
          if (meetingId) {
            calendarDoc = await calendarCollection.findOne({ meetingId: meetingId });
          }
          
          // If not found by meetingId, try to find by startTime (within a reasonable range)
          if (!calendarDoc && startTime) {
            const startDate = new Date(startTime);
            const timeRangeStart = new Date(startDate.getTime() - 30 * 60 * 1000); // 30 minutes before
            const timeRangeEnd = new Date(startDate.getTime() + 30 * 60 * 1000); // 30 minutes after
            
            calendarDoc = await calendarCollection.findOne({
              $or: [
                { startTime: { $gte: timeRangeStart.toISOString(), $lte: timeRangeEnd.toISOString() } },
                { 'timestamps.startTime': { $gte: timeRangeStart.toISOString(), $lte: timeRangeEnd.toISOString() } }
              ]
            });
          }
          
          // Extract email addresses from attendees field
          if (calendarDoc && Array.isArray(calendarDoc.attendees)) {
            participantEmails = calendarDoc.attendees
              .map(attendee => {
                if (attendee && typeof attendee === 'object') {
                  return attendee.email || attendee.mail || attendee.address || null;
                }
                return null;
              })
              .filter(Boolean);
            console.log(`Found ${participantEmails.length} attendees from calendar collection`);
          } else {
            console.log('No calendar document found or attendees field not found, falling back to meetingInfo participants');
            // Fallback to meetingInfo participants if calendar not found
            if (Array.isArray(meetingInfo?.participants)) {
              participantEmails = meetingInfo.participants.map((p) => {
                if (typeof p === 'string') return p;
                if (p && typeof p === 'object') {
                  return p.email || p.mail || p.address || p.user?.email || null;
                }
                return null;
              }).filter(Boolean);
            }
          }

          // Resolve userIds for all participant emails
          const participantUserIds = [];
          for (const email of participantEmails) {
            if (email) {
              const participantUserId = await fetchUserIdFromEmail(email);
              if (participantUserId) {
                participantUserIds.push(participantUserId);
                console.log(`Resolved userId ${participantUserId} for participant email: ${email}`);
              } else {
                console.log(`Could not resolve userId for participant email: ${email}`);
              }
            }
          }

          // Construct meeting_link from meetingCode
          let meetingLink = null;
          if (meetingInfo?.meetingCode) {
            meetingLink = `https://meet.google.com/${meetingInfo.meetingCode}`;
          }
          
          // If meetingCode not available, try to get hangoutLink from calendar document
          if (!meetingLink && calendarDoc?.event_data?.hangoutLink) {
            meetingLink = calendarDoc.event_data.hangoutLink;
            console.log(`Found meeting_link from calendar document: ${meetingLink}`);
          }

          // Get meetingName from calendar.event_data.summary if available
          const calendarSummary = calendarDoc?.event_data?.summary || null;
          if (calendarSummary) {
            console.log(`Found calendar summary: ${calendarSummary}`);
          }

          // Create summary document
          const doc = {
            userId,
            recordingInitiatorEmail,
            meetingId,
            meetingName: calendarSummary || meetingTitle,
            meeting_link: meetingLink,
            participants: participantEmails.length > 0 ? participantEmails : (meetingInfo?.participants || null),
            timestamps: {
              startTime,
              endTime
            },
            summary,
            createdAt: new Date().toISOString()
          };

          // Store summary in initiator's database
          const initiatorCollection = await getMongoCollection(userId, MONGO_COLLECTION_NAME);
          if (initiatorCollection) {
            const result = await initiatorCollection.insertOne(doc);
            console.log(`Successfully stored transcript summary in MongoDB database '${userId}' collection '${MONGO_COLLECTION_NAME}'`);
            console.log(`Document ID: ${result.insertedId}`);
          }

          // Store summary in all participants' userId databases
          for (const participantUserId of participantUserIds) {
            // Skip if participant userId is same as initiator
            if (participantUserId === userId) {
              continue;
            }
            
            const participantCollection = await getMongoCollection(participantUserId, MONGO_COLLECTION_NAME);
            if (participantCollection) {
              try {
                const participantDoc = {
                  ...doc,
                  userId: participantUserId // Update userId for participant's database
                };
                await participantCollection.insertOne(participantDoc);
                console.log(`Successfully stored transcript summary in participant database '${participantUserId}' collection '${MONGO_COLLECTION_NAME}'`);
              } catch (participantErr) {
                console.error(`Failed to store summary in participant database '${participantUserId}':`, participantErr.message);
              }
            }
          }
        } catch (mongoErr) {
          console.error('Failed to store summary in MongoDB:', mongoErr.message);
        }
      } else {
        if (!MONGO_URI) {
          console.log('MONGO_URI not set; skipping MongoDB storage for this summary.');
        } else {
          console.log('MongoDB connection failed; skipping MongoDB storage for this summary.');
        }
      }
    } else {
      console.log('No recording initiator email or unified_token provided; skipping MongoDB storage (userId required).');
    }
    
    return {
      success: true,
      transcript: result.text,
      summary: summary,
      meetingId,
      meetingTitle
    };
  } catch (error) {
    console.error(`Error processing transcript for track ${trackId}:`, error.message);
    
    // Clean up temp file on error
    if (tempAudioFile && fs.existsSync(tempAudioFile)) {
      try {
        fs.unlinkSync(tempAudioFile);
        console.log(`Cleaned up temporary audio file after error for track ${trackId}`);
      } catch (unlinkErr) {
        // Ignore cleanup errors
      }
    }
    
    return {
      success: false,
      error: error.message
    };
  }
}

// ============================================================================
// EXPRESS SERVER SETUP
// ============================================================================

const app = express();
app.use(express.json());

// Serve static files (HTML, JS, CSS) from the samples directory
app.use(express.static(__dirname));

/**
 * GET /config.json
 * Returns client configuration for Meet add-on
 * Used by SIDE_PANEL.html to configure the add-on
 */
app.get('/config.json', (req, res) => {
  res.json({
    CLOUD_PROJECT_NUMBER: process.env.CLOUD_PROJECT_NUMBER || '151989094221',
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '151989094221-4cfemfo2mkvmn9n6fo6n8iplu7ns8jv0.apps.googleusercontent.com',
    MAIN_STAGE_URL: process.env.MAIN_STAGE_URL || '',
    WEBSOCKET_URL: process.env.WEBSOCKET_URL || 'ws://localhost:3000'
  });
});

const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });

// Track state map: trackId -> { filename, stream, mimeType, meetingInfo, startTime, pendingChunks }
const tracks = new Map();

// ============================================================================
// WEBSOCKET HANDLERS
// ============================================================================

/**
 * WebSocket Connection Handler
 * Handles real-time audio streaming from Meet add-on
 * 
 * Connection URL: ws://host:port?trackId=xxx
 * 
 * Message Types:
 *   - 'meta': Initial metadata (mimeType, trackId)
 *   - 'stop': Signal to stop recording and process
 *   - 'meetingInfo': Meeting information (participants, meetingId, etc.)
 *   - Binary: Audio data chunks
 */
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const trackId = url.searchParams.get('trackId') || `track-${Date.now()}`;

  console.log(`WebSocket connected for trackId=${trackId} from ${req.socket.remoteAddress}`);

  tracks.set(trackId, {
    filename: null,
    stream: null,
    mimeType: null,
    pendingChunks: [],
    meetingInfo: null,
    startTime: new Date().toISOString()
  });

  ws.on('message', (data, isBinary) => {
    const entry = tracks.get(trackId);
    if (!entry) {
      console.warn('Received message for unknown track, ignoring');
      return;
    }

    // Text frames: JSON control messages
    if (!isBinary) {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch (err) {
        console.warn('Received non-JSON text frame:', data.toString());
        return;
      }

      if (msg.type === 'meta') {
        // Create filename and open write stream
        const mime = msg.mimeType || '';
        const ext = extFromMime(mime);
        const safeId = trackId.replace(/[^a-z0-9-_]/gi, '_');
        const filename = `${safeId}-${Date.now()}.${ext}`;
        const filepath = path.join(RECORDINGS_DIR, filename);
        
        try {
          const stream = fs.createWriteStream(filepath, { flags: 'a' });
          entry.filename = filename;
          entry.filepath = filepath;
          entry.stream = stream;
          entry.mimeType = mime;
          console.log(`Started recording ${filename} for track ${trackId} (mime=${mime})`);
          
          // Flush any pending chunks collected before meta
          if (entry.pendingChunks && entry.pendingChunks.length) {
            for (const buf of entry.pendingChunks) stream.write(buf);
            entry.pendingChunks.length = 0;
          }
        } catch (err) {
          console.error('Failed to create write stream:', err);
          ws.send(JSON.stringify({ type: 'error', message: 'server_write_error' }));
        }
      }
      else if (msg.type === 'stop') {
        // Finalize file and process
        const filepath = entry.filepath;
        if (entry.stream) {
          entry.stream.end(async () => {
            console.log(`Finished recording ${entry.filename} for track ${trackId}`);
            
            const rawFilename = entry.filename;
            const rawFilepath = entry.filepath;
            
            const hasAudio = await hasMeaningfulAudio(rawFilepath);
            if (!hasAudio) {
              console.log(`Skipping noise-only file: ${rawFilename} (track ${trackId})`);
              fs.unlink(rawFilepath, (unlinkErr) => {
                if (unlinkErr) console.warn(`Failed to delete noise file ${rawFilepath}:`, unlinkErr);
                else console.log(`Deleted noise file: ${rawFilename}`);
              });
              ws.send(JSON.stringify({
                type: 'done',
                trackId,
                filePath: null,
                skipped: 'noise_only'
              }));
              setTimeout(() => tracks.delete(trackId), 1000);
              return;
            }
            
            // Process: decode → transcribe → summarize → store → cleanup
            processAndStoreTranscript(rawFilepath, trackId, entry.meetingInfo)
              .then((result) => {
                if (result.success) {
                  console.log(`Transcript summary stored for meeting: ${result.meetingTitle}`);
                  ws.send(JSON.stringify({
                    type: 'done',
                    trackId,
                    filePath: null
                  }));
                } else {
                  console.error(`Failed to store transcript: ${result.error}`);
                  ws.send(JSON.stringify({
                    type: 'done',
                    trackId,
                    filePath: null,
                    error: result.error
                  }));
                }
              })
              .catch((err) => {
                console.error(`Error in transcript processing:`, err);
                ws.send(JSON.stringify({
                  type: 'done',
                  trackId,
                  filePath: null,
                  error: err.message
                }));
              });
          });
        } else {
          ws.send(JSON.stringify({ type: 'done', trackId, filePath: null }));
        }
        setTimeout(() => tracks.delete(trackId), 1000);
      }
      else if (msg.type === 'meetingInfo') {
        // Store meeting info for later use
        entry.meetingInfo = msg.meetingInfo || {};
        entry.startTime = msg.meetingInfo?.startTime || entry.startTime || new Date().toISOString();
        const recordingEmail = entry.meetingInfo.recordingInitiatorEmail || entry.meetingInfo.userEmail;
        console.log(`Received meetingInfo for track ${trackId}:`, {
          meetingId: entry.meetingInfo.meetingId || entry.meetingInfo.meetingCode,
          meetingTitle: entry.meetingInfo.meetingTitle,
          participants: entry.meetingInfo.participants?.length || 0,
          recordingInitiatorEmail: recordingEmail || 'not provided'
        });
        if (recordingEmail) {
          console.log(`Recording initiator email captured: ${recordingEmail}`);
        }
      }
      else {
        console.log('Received unknown control message:', msg);
      }
    }
    // Binary frames: write to file (append)
    else {
      const buf = Buffer.from(data);
      if (entry.stream) {
        entry.stream.write(buf, (err) => {
          if (err) {
            console.error('Error writing chunk to file:', err);
          }
        });
      } else {
        // If we haven't received meta yet, buffer chunks temporarily
        console.log(`Buffering chunk for track ${trackId} until meta arrives (size=${buf.length})`);
        entry.pendingChunks.push(buf);
        if (entry.pendingChunks.length > 500) {
          console.warn('Too many pending chunks, closing connection for', trackId);
          ws.close(1011, 'too_many_pending_chunks');
        }
      }
    }
  });

  ws.on('close', async (code, reason) => {
    console.log(`Connection closed for track ${trackId} (code=${code})`);
    const entry = tracks.get(trackId);
    
    if (entry && entry.stream) {
      entry.stream.end(async () => {
        console.log(`Stream closed for ${entry.filename} (track ${trackId})`);
        
        if (entry.filepath && fs.existsSync(entry.filepath)) {
          const rawFilename = entry.filename;
          const rawFilepath = entry.filepath;
          
          const hasAudio = await hasMeaningfulAudio(rawFilepath);
          if (!hasAudio) {
            console.log(`Skipping noise-only file on close: ${rawFilename} (track ${trackId})`);
            fs.unlink(rawFilepath, (unlinkErr) => {
              if (unlinkErr) console.warn(`Failed to delete noise file ${rawFilepath}:`, unlinkErr);
            });
            tracks.delete(trackId);
            return;
          }
          
          console.log(`Processing file on connection close: ${rawFilename}`);
          
          processAndStoreTranscript(rawFilepath, trackId, entry.meetingInfo)
            .then((result) => {
              if (result.success) {
                console.log(`Transcript summary stored for meeting: ${result.meetingTitle} (on close)`);
              } else {
                console.error(`Failed to store transcript: ${result.error}`);
              }
            })
            .catch((err) => {
              console.error(`Error in transcript processing (on close):`, err);
            });
        }
      });
    }
    else {
      // If there were pending chunks but no meta, write them to a file
      if (entry && entry.pendingChunks && entry.pendingChunks.length) {
        const filename = `${trackId}-nosource-${Date.now()}.webm`;
        const filepath = path.join(RECORDINGS_DIR, filename);
        
        try {
          fs.writeFileSync(filepath, Buffer.concat(entry.pendingChunks));
          console.log(`Saved buffered chunks to ${filename} for track ${trackId}`);
          
          const hasAudio = await hasMeaningfulAudio(filepath);
          if (!hasAudio) {
            console.log(`Skipping noise-only buffered chunks file: ${filename} (track ${trackId})`);
            fs.unlink(filepath, (unlinkErr) => {
              if (unlinkErr) console.warn(`Failed to delete noise file ${filepath}:`, unlinkErr);
            });
            tracks.delete(trackId);
            return;
          }
          
          processAndStoreTranscript(filepath, trackId, entry.meetingInfo)
            .then((result) => {
              if (result.success) {
                console.log(`Transcript summary stored for buffered chunks: ${result.meetingTitle}`);
              } else {
                console.error(`Failed to store transcript: ${result.error}`);
              }
            })
            .catch((err) => {
              console.error(`Error in transcript processing (buffered chunks):`, err);
            });
        } catch (err) {
          console.error('Failed to persist buffered chunks:', err);
        }
      }
    }
    
    tracks.delete(trackId);
  });

  ws.on('error', (err) => {
    console.error(`WebSocket error for track ${trackId}:`, err);
  });
});

// ============================================================================
// SERVER STARTUP
// ============================================================================

// Upgrade HTTP server to WebSocket when appropriate
server.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

// Start HTTP server
server.listen(PORT, () => {
  console.log('\n' + '='.repeat(60));
  console.log(`Server running on port ${PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}`);
  console.log(`Config endpoint: http://localhost:${PORT}/config.json`);
  console.log('='.repeat(60) + '\n');
});
