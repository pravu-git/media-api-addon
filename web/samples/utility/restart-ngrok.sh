#!/bin/bash
# Script to restart ngrok properly

echo "Checking if ngrok is running..."
if pgrep -f "ngrok http" > /dev/null; then
    echo "Stopping existing ngrok..."
    pkill -f "ngrok http"
    sleep 2
fi

echo "Checking if server is running on port 8080..."
if lsof -i :8080 > /dev/null 2>&1; then
    echo "✅ Server is running on port 8080"
else
    echo "❌ Server is NOT running on port 8080"
    echo "Please start the server first: cd web/samples && npm start"
    exit 1
fi

echo "Starting ngrok..."
ngrok http 8080 --host-header=rewrite

