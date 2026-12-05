#!/usr/bin/env bash
# exit on error
set -o errexit

# Install dependencies
echo "📦 Installing npm dependencies..."
npm install

echo "✅ Build completed successfully"
