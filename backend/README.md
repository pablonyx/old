# Keystone Backend

The API server for the Keystone automated web testing platform.

## Development Setup

### Prerequisites

- Python 3.9+
- [Poetry](https://python-poetry.org/docs/#installation)

### Getting Started

1. Set up the development environment:

```bash
# Run the setup script
./setup_dev.sh
```

This will:
- Install all dependencies using Poetry
- Set up pre-commit hooks

### Code Quality Tools

We use the following tools to maintain code quality:

#### Black

[Black](https://black.readthedocs.io/en/stable/) is an opinionated code formatter.

```bash
# Format all files
poetry run black .
```

#### MyPy

[MyPy](https://mypy.readthedocs.io/en/stable/) is a static type checker for Python.

```bash
# Run type checking
poetry run mypy .
```

#### Ruff

[Ruff](https://github.com/charliermarsh/ruff) is a fast Python linter.

```bash
# Run linting
poetry run ruff .

# Fix auto-fixable issues
poetry run ruff --fix .
```

#### Pre-commit

[Pre-commit](https://pre-commit.com/) runs all the above tools automatically before each commit.

```bash
# Run all hooks manually
poetry run pre-commit run --all-files
```

## Project Structure

- `app/` - Main application code
  - `main.py` - FastAPI application entrypoint
  - `routes/` - API endpoints
  - `models/` - SQLAlchemy & Pydantic models
  - `db/` - Database connection & utilities
- `migrations/` - Alembic database migrations
