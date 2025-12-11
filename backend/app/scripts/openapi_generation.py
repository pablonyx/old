#!/usr/bin/env python
import json
import sys
from pathlib import Path

from fastapi.openapi.utils import get_openapi

# Ensure the repository root is on the import path so `import backend` works even
# when this file is executed directly via `python backend/app/scripts/openapi_generation.py`.
#   backend/app/scripts/openapi_generation.py  → parents[0] = backend/app
REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.append(str(REPO_ROOT))
sys.path.append(str(BACKEND_ROOT))

from backend.app.main import app  # noqa: E402  (after sys.path mutation)

# ---------------------------------------------------------------------------
# Generate the spec
# ---------------------------------------------------------------------------
spec = get_openapi(title=app.title, version=app.version, routes=app.routes)

# Write to backend/docs/openapi.json so the frontend generator can pick it up
out = REPO_ROOT / "backend" / "docs" / "openapi.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(spec, indent=2))
print(f"✅  Wrote {out.relative_to(REPO_ROOT)}")
