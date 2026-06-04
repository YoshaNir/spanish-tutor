#!/bin/bash
# Spanish Tutor AI — Setup for macOS/Linux
set -e

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

echo ""
echo "╔═══════════════════════════════════════╗"
echo "║   🇪🇸  Spanish Tutor AI — Setup       ║"
echo "╚═══════════════════════════════════════╝"
echo ""

# Check Python 3
if ! command -v python3 &>/dev/null; then
  echo "❌  Python 3 not found. Install it from https://python.org"
  exit 1
fi

PY_VER=$(python3 -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')")
echo "✅  Python $PY_VER found"

# Create venv
echo "📦  Creating virtual environment..."
python3 -m venv venv
source venv/bin/activate

# Install deps
echo "📥  Installing dependencies..."
pip install -q --upgrade pip
pip install -q -r requirements.txt
echo "✅  Dependencies installed"

# Data dir
mkdir -p data

# Create start.sh
cat > start.sh << 'STARTEOF'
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
STARTEOF
chmod +x start.sh

# Create macOS double-clickable .command launcher
APP_COMMAND="Spanish Tutor AI.command"
cat > "$APP_COMMAND" << 'CMDEOF'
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
CMDEOF
chmod +x "$APP_COMMAND"

echo ""
echo "╔═══════════════════════════════════════╗"
echo "║   ✅  Setup Complete!                 ║"
echo "╚═══════════════════════════════════════╝"
echo ""
echo "  To launch the app:"
echo "  • Double-click  'Spanish Tutor AI.command'  in Finder"
echo "  • Or run:  ./start.sh"
echo ""
echo "  ⚠️   You'll need an Anthropic API key:"
echo "       1. Get one at https://console.anthropic.com"
echo "       2. Open the app → Settings → paste your key"
echo ""
