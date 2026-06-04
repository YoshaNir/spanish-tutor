#!/bin/bash
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"
source venv/bin/activate

# Give the server a moment then open browser
(sleep 1.5 && open http://localhost:8765) &

echo ""
echo "╔═══════════════════════════════════════╗"
echo "║   🇪🇸  Spanish Tutor AI               ║"
echo "╚═══════════════════════════════════════╝"
echo ""
echo "  App is running at http://localhost:8765"
echo "  Your browser will open automatically."
echo "  Close this window to stop the server."
echo ""
python3 app.py
