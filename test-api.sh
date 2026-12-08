#!/usr/bin/env bash
set -e
BASE="${1:-[https://syntheor.onrender.com](https://syntheor.onrender.com)}"
echo "1. Health:" && curl -sf "$BASE/api/health" && echo ""
echo "2. AI Check:" && curl -sf "$BASE/api/ai-check" && echo ""
echo "3. DB Check:" && curl -sf "$BASE/api/db-check" && echo ""
echo "4. Standalone Chat:" && curl -sf -X POST "$BASE/api/agent/chat" \
  -H "Content-Type: application/json" \
  -d '{"prompt":"How do I prevent SQL injection in Express?"}' && echo ""
