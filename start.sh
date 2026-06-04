#!/bin/bash
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"
source venv/bin/activate
echo ""
echo "🇪🇸  Starting Spanish Tutor AI..."
echo "📍  Open your browser at: http://localhost:8765"
echo "    (Press Ctrl+C to stop)"
echo ""
python3 app.py
