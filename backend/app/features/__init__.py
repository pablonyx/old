"""
Import <feature>.models so Base.metadata is populated with all tables.
This is used for SQLAlchemy reflection and migrations.
"""
from importlib import import_module
from pathlib import Path


def import_all_models() -> None:
    """Import all models from features so metadata is complete."""
    HERE = Path(__file__).parent
    if not HERE.exists():
        return  # During transition, this file might exist but directory structure might not

    # List of all known features with models
    features_with_models = [
        "users",
        "organizations",
        "invites",
        "runs",
        "tests",
        "suites",
        "environments",
        "artifacts",
        "apikeys",
        "integrations",
        "schedules",
        "files",
        "scenario_tables",
        "ai",
        "ai_chat",
    ]

    # Import models from all feature directories
    for pkg_name in features_with_models:
        try:
            # Import the models module to register tables with metadata
            import_module(f"backend.app.features.{pkg_name}.models")
        except ImportError as e:
            import logging

            logging.warning(f"Could not import models from {pkg_name}: {e}")

    # Also try to dynamically discover any we missed
    for pkg in (p for p in HERE.iterdir() if p.is_dir() and (p / "models.py").exists()):
        try:
            if pkg.name not in features_with_models:
                import_module(f"backend.app.features.{pkg.name}.models")
        except ImportError:
            import logging

            logging.warning(f"Could not import models from {pkg.name}")


# Run the model import
try:
    import_all_models()
except Exception as e:
    import logging

    logging.warning(f"Failed to import feature models: {e}")
