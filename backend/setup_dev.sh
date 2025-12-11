#!/bin/bash
set -e

# Navigate to the project root
cd "$(dirname "$0")"

echo "🏗️ Setting up development environment..."

# Make sure Poetry is available
if ! command -v poetry &> /dev/null; then
    echo "❌ Poetry not found. Please install it first:"
    echo "   curl -sSL https://install.python-poetry.org | python3 -"
    exit 1
fi

# Install dependencies with Poetry
echo "📦 Installing dependencies..."
poetry install --no-root

# Install pre-commit hooks
echo "🪝 Installing pre-commit hooks..."
poetry run pre-commit install

echo "✅ Setup complete! Development environment is ready."
echo ""
echo "You can now run:"
echo "  - poetry run black . # Format code"
echo "  - poetry run mypy . # Type check"
echo "  - poetry run pre-commit run --all-files # Run all hooks"
