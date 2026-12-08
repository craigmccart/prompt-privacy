#!/usr/bin/env bash
# ============================================================
# PromptPrivacy — Run Privacy Policy Scanner
# ============================================================
# Usage:
#   ./run-scanner.sh           # Full live scan (upserts to Supabase)
#   ./run-scanner.sh --dry-run # Test without writing to database
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$SCRIPT_DIR/backend"

echo "🛡️  PromptPrivacy Scanner"
echo "========================"

# Check Python is available
if ! command -v python &> /dev/null && ! command -v python3 &> /dev/null; then
    echo "❌ Python not found. Install Python 3.10+ first."
    exit 1
fi

PYTHON_CMD=$(command -v python3 2>/dev/null || command -v python)

# Check backend directory exists
if [ ! -d "$BACKEND_DIR" ]; then
    echo "❌ Backend directory not found at: $BACKEND_DIR"
    exit 1
fi

# Check for .env file
if [ ! -f "$BACKEND_DIR/.env" ]; then
    echo "❌ No .env file found in $BACKEND_DIR"
    echo "   Copy .env.example to .env and fill in your API keys:"
    echo "   cp $BACKEND_DIR/.env.example $BACKEND_DIR/.env"
    exit 1
fi

# Create/activate virtual environment if it doesn't exist
if [ ! -d "$BACKEND_DIR/venv" ] && [ ! -d "$BACKEND_DIR/.venv" ]; then
    echo "📦 Creating virtual environment..."
    $PYTHON_CMD -m venv "$BACKEND_DIR/venv"
fi

# Detect which venv directory exists
if [ -d "$BACKEND_DIR/venv" ]; then
    VENV_DIR="$BACKEND_DIR/venv"
elif [ -d "$BACKEND_DIR/.venv" ]; then
    VENV_DIR="$BACKEND_DIR/.venv"
fi

# Activate venv (cross-platform)
if [ -f "$VENV_DIR/Scripts/activate" ]; then
    # Windows (Git Bash / MSYS2)
    source "$VENV_DIR/Scripts/activate"
elif [ -f "$VENV_DIR/bin/activate" ]; then
    # macOS / Linux
    source "$VENV_DIR/bin/activate"
fi

# Install/update dependencies
echo "📦 Installing dependencies..."
pip install -q -r "$BACKEND_DIR/requirements.txt"

# Run the scanner
echo ""
echo "🚀 Starting scanner..."
echo ""
cd "$BACKEND_DIR"
$PYTHON_CMD main.py "$@"
