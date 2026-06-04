# 🇪🇸 Spanish Tutor AI

A FastAPI + Claude AI powered Spanish tutor with voice input/output, adaptive exams, and SQLite progress tracking.

## Features

- Conversational Spanish lessons powered by Claude AI
- Voice input and output
- Adaptive exams that adjust to your level
- Progress tracking with SQLite

---

## Requirements

- Python 3.9 or higher
- An **Anthropic API key** — get one free at [console.anthropic.com](https://console.anthropic.com)
- Microphone (for voice input)

---

## Installation

### 🪟 Windows

1. **Install Python** (if not already installed):
   - Download from [python.org/downloads](https://www.python.org/downloads/)
   - During install, check **"Add Python to PATH"**

2. **Clone the repo:**
   ```
   git clone https://github.com/YoshaNir/spanish-tutor.git
   cd spanish-tutor
   ```

3. **Create a virtual environment and install dependencies:**
   ```
   python -m venv venv
   venv\Scripts\activate
   pip install -r requirements.txt
   ```

4. **Set your Anthropic API key:**
   ```
   set ANTHROPIC_API_KEY=your_api_key_here
   ```
   > To make it permanent: search "Environment Variables" in Windows Settings and add it there.

5. **Run the app:**
   ```
   python app.py
   ```

6. **Open in browser:**
   ```
   http://localhost:8765
   ```

---

### 🍎 macOS

1. **Install Python** (if not already installed):
   ```bash
   brew install python
   ```
   > Don't have Homebrew? Install it from [brew.sh](https://brew.sh)

2. **Clone the repo:**
   ```bash
   git clone https://github.com/YoshaNir/spanish-tutor.git
   cd spanish-tutor
   ```

3. **Run the setup script** (creates venv and installs everything automatically):
   ```bash
   chmod +x setup.sh && ./setup.sh
   ```

4. **Set your Anthropic API key:**
   ```bash
   export ANTHROPIC_API_KEY=your_api_key_here
   ```
   > To make it permanent, add that line to your `~/.zshrc` or `~/.bash_profile`.

5. **Start the app:**
   ```bash
   ./start.sh
   ```
   > Or double-click **`Spanish Tutor AI.command`** in Finder for a one-click launch.

6. **Open in browser:**
   ```
   http://localhost:8765
   ```

---

### 🐧 Linux (Ubuntu / Debian)

1. **Install system dependencies:**
   ```bash
   sudo apt update
   sudo apt install python3 python3-pip python3-venv
   ```

2. **Clone the repo:**
   ```bash
   git clone https://github.com/YoshaNir/spanish-tutor.git
   cd spanish-tutor
   ```

3. **Create a virtual environment and install dependencies:**
   ```bash
   python3 -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```

4. **Set your Anthropic API key:**
   ```bash
   export ANTHROPIC_API_KEY=your_api_key_here
   ```
   > To make it permanent, add that line to your `~/.bashrc`.

5. **Run the app:**
   ```bash
   source venv/bin/activate
   python app.py
   ```

6. **Open in browser:**
   ```
   http://localhost:8765
   ```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `API key not found` error | Make sure `ANTHROPIC_API_KEY` is set in your environment |
| Port 8765 already in use | Change the port in `app.py` or kill the process using that port |
| `setup.sh` permission denied on macOS | Run `chmod +x setup.sh` first |
| Voice input not working | Check microphone permissions in System Settings / browser |
