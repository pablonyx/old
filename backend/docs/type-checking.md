# Type Checking

## Commands
```bash
make mypy         # Run type checker (must pass before commit)
make mypy-strict  # Ultimate goal: 0 errors

# Helper script
cd backend && python3 scripts/mypy_helper.py [error-code]
```

## Essential Patterns
```python
from typing import Dict, List, Optional, Any, Union

# Always complete signatures
def process_data(data: Dict[str, Any]) -> Optional[str]:
    return data.get("key")

# SQLAlchemy 2.0 style
from sqlalchemy.orm import Mapped, mapped_column

class User(Base):
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(unique=True)
    name: Mapped[Optional[str]] = mapped_column(nullable=True)
```

## Status
- **Current**: 381 errors (down from 620)
- **Target**: 0 errors
- **Quick wins**: 98 errors (unused ignores + missing annotations)
