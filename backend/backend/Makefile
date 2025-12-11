.PHONY: help test mypy mypy-critical lint format check-all install

help:
	@echo "Available commands:"
	@echo "  make install       - Install dependencies"
	@echo "  make test         - Run tests"
	@echo "  make mypy         - Run full mypy type checking"
	@echo "  make mypy-critical - Check for undefined variables (MUST PASS)"
	@echo "  make lint         - Run linting"
	@echo "  make format       - Format code with black"
	@echo "  make check-all    - Run all checks"

install:
	pip install -r requirements.txt
	pip install mypy types-requests types-redis types-croniter

test:
	python -m pytest

mypy:
	@echo "🔍 Running full mypy check..."
	mypy . --show-error-codes

mypy-critical:
	@echo "🚨 Checking for critical errors (undefined variables)..."
	python scripts/check_undefined_vars.py

lint:
	ruff check .

format:
	black .

# This is what should run before every commit
check-all: mypy-critical lint
	@echo "✅ All critical checks passed!"
	@echo "ℹ️  Run 'make mypy' for full type checking"
