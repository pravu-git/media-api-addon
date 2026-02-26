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
 * @fileoverview Entry to samples server
 */
const express = require('express');
const path = require('path');
const app = express();

// Set Content Security Policy headers to allow ngrok resources and Google Meet SDK
// NOTE: Restart the server after making changes to this CSP for changes to take effect
// This CSP explicitly allows:
// - Fonts from https://assets.ngrok.com (via font-src and default-src)
// - Images from https://ngrok.com (via img-src)
// - All ngrok domains (*.ngrok-free.dev, *.ngrok-free.app, *.ngrok.io)
// IMPORTANT: If ngrok is adding its own CSP headers, they may override these.
// To fix: Use ngrok authtoken to bypass warning page, or configure ngrok to not add CSP headers.
app.use((req, res, next) => {
  const csp = "default-src 'self' https://cdn.ngrok.com https://assets.ngrok.com https://ngrok.com https://*.ngrok.io https://*.ngrok-free.dev https://*.ngrok-free.app https://meet.google.com https://www.gstatic.com https://*.gstatic.com https://apis.google.com https://accounts.google.com https://*.google.com https://*.googleapis.com 'unsafe-eval' 'unsafe-inline'; " +
    "font-src 'self' https://cdn.ngrok.com https://assets.ngrok.com https://*.ngrok.io https://*.ngrok-free.dev https://*.ngrok-free.app https://fonts.googleapis.com https://fonts.gstatic.com https://*.gstatic.com https://*.google.com https://meet.google.com data: blob:; " +
    "img-src 'self' https://cdn.ngrok.com https://assets.ngrok.com https://ngrok.com https://*.ngrok.io https://*.ngrok-free.dev https://*.ngrok-free.app https://www.gstatic.com https://*.gstatic.com https://*.googleusercontent.com https://*.google.com https://meet.google.com data: blob: https:; " +
    "script-src 'self' https://cdn.ngrok.com https://accounts.google.com https://www.gstatic.com https://*.gstatic.com https://apis.google.com https://*.google.com https://meet.google.com 'unsafe-inline' 'unsafe-eval'; " +
    "style-src 'self' https://cdn.ngrok.com https://assets.ngrok.com https://fonts.googleapis.com https://www.gstatic.com https://*.gstatic.com https://*.google.com https://meet.google.com 'unsafe-inline'; " +
    "connect-src 'self' https://*.ngrok.io https://*.ngrok-free.dev https://*.ngrok-free.app https://accounts.google.com https://www.googleapis.com https://*.googleapis.com https://*.google.com https://meet.google.com https://www.gstatic.com https://*.gstatic.com ws://localhost:* wss://* https://*;";
  
  // Set CSP header - use setHeader to ensure it's set (ngrok may override, but we try)
  res.setHeader('Content-Security-Policy', csp);
  
  // Also set as X-Content-Security-Policy for older browsers (though not needed for modern ones)
  // This won't help if ngrok overrides, but ensures our CSP is sent
  
  next();
});

// Serve the side panel at the root URL FIRST (before static middleware)
// This ensures SIDE_PANEL.html is served, not dist/index.html
app.get('/', async (req, res) => {
  res.sendFile(path.join(__dirname, 'SIDE_PANEL.html'));
});

// Serve static files from dist directory (for bundle.js and other assets)
// Only serve from /dist/ path, not root, to avoid index.html conflicts
app.use('/dist', express.static('dist'));

// Serve other static files but exclude index.html files
// Use a custom middleware to skip index.html
const staticFiles = express.static(__dirname, { index: false });
app.use((req, res, next) => {
  // Skip if it's trying to serve an index.html file
  if (req.path === '/' || req.path === '/index.html' || req.path.endsWith('/index.html')) {
    return next(); // Let route handlers deal with it
  }
  staticFiles(req, res, next);
});

// Serve the main stage
app.get('/mainstage.html', async (req, res) => {
  res.sendFile(path.join(__dirname, 'mainstage.html'));
});

// Test endpoint
app.get('/test.html', async (req, res) => {
  res.sendFile(path.join(__dirname, 'test.html'));
});

// Debug tool endpoint
app.get('/debug-cors.html', async (req, res) => {
  res.sendFile(path.join(__dirname, 'debug-cors.html'));
});

// Add logging middleware to debug requests
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

app.listen(8080, () => {
  console.log('Server successfully running on port 8080');
  console.log('Test page available at: http://localhost:8080/test.html');
  console.log('Side panel available at: http://localhost:8080/');
});
