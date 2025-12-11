from importlib import import_module
from pathlib import Path

from fastapi import APIRouter

# Unified router for all feature endpoints.
api_router = APIRouter()

# Directory containing all feature packages
FEATURES_DIR = Path(__file__).resolve().parents[2] / "features"

# Dynamically import each <feature>.endpoints module and include its router.
for pkg in FEATURES_DIR.iterdir():
    if not pkg.is_dir():
        continue
    endpoints_file = pkg / "endpoints.py"
    if not endpoints_file.exists():
        continue

    module_path = f"backend.app.features.{pkg.name}.endpoints"
    mod = import_module(module_path)
    if hasattr(mod, "router"):
        api_router.include_router(mod.router)
    
    # Also check for WebSocket endpoints
    ws_endpoints_file = pkg / "ws_endpoints.py"
    if ws_endpoints_file.exists():
        ws_module_path = f"backend.app.features.{pkg.name}.ws_endpoints"
        ws_mod = import_module(ws_module_path)
        if hasattr(ws_mod, "router"):
            api_router.include_router(ws_mod.router)
