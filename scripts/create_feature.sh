#!/bin/bash

# Script to create a new feature module following our backend playbook
# Usage: ./scripts/create_feature.sh <feature_name>

# Check if a feature name was provided
if [ -z "$1" ]; then
  echo "Error: Feature name is required"
  echo "Usage: ./scripts/create_feature.sh <feature_name>"
  exit 1
fi

FEATURE_NAME=$1
FEATURE_DIR="backend/app/features/$FEATURE_NAME"
FEATURE_CLASS="$(tr '[:lower:]' '[:upper:]' <<< ${FEATURE_NAME:0:1})${FEATURE_NAME:1}"

# Check if feature already exists
if [ -d "$FEATURE_DIR" ]; then
  echo "Error: Feature '$FEATURE_NAME' already exists at $FEATURE_DIR"
  exit 1
fi

# Create the feature directory
mkdir -p "$FEATURE_DIR"
mkdir -p "$FEATURE_DIR/tests"

# Create __init__.py
cat > "$FEATURE_DIR/__init__.py" << EOF
"""
$FEATURE_NAME feature module.

This module provides functionality for $FEATURE_NAME management.
"""

from backend.app.features.$FEATURE_NAME.models import *  # noqa
EOF

# Create models.py
cat > "$FEATURE_DIR/models.py" << EOF
"""SQLAlchemy models for $FEATURE_NAME feature."""

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


# Add your models here
# class YourModel(Base):
#     __tablename__ = "${FEATURE_NAME}_table"
#
#     id = Column(Integer, primary_key=True)
#     name = Column(String, nullable=False)
#     description = Column(Text)
#     created_at = Column(DateTime(timezone=True), server_default=func.now())
EOF

# Create schemas.py
cat > "$FEATURE_DIR/schemas.py" << EOF
"""Pydantic schemas for $FEATURE_NAME feature."""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel


# Base schema with common attributes
class ${FEATURE_CLASS}Base(BaseModel):
    """Base schema for ${FEATURE_CLASS} objects."""

    # Define common fields here
    # name: str
    # description: Optional[str] = None


class ${FEATURE_CLASS}Create(${FEATURE_CLASS}Base):
    """Schema for creating a new ${FEATURE_CLASS}."""

    # Add fields specific to creation
    pass


class ${FEATURE_CLASS}Update(BaseModel):
    """Schema for updating an existing ${FEATURE_CLASS}."""

    # Add fields that can be updated
    # name: Optional[str] = None
    # description: Optional[str] = None


class ${FEATURE_CLASS}Out(${FEATURE_CLASS}Base):
    """Schema for ${FEATURE_CLASS} responses."""

    id: int
    created_at: datetime

    class Config:
        orm_mode = True
EOF

# Create crud.py
cat > "$FEATURE_DIR/crud.py" << EOF
"""CRUD operations for $FEATURE_NAME feature."""

from typing import List, Optional

from sqlalchemy.orm import Session

from backend.app.features.$FEATURE_NAME import models, schemas


# Example CRUD functions - adjust based on your models
def get(db: Session, id: int) -> Optional[models.YourModel]:
    """
    Get a single item by ID.

    Args:
        db: Database session
        id: Item ID

    Returns:
        Item or None if not found
    """
    return db.query(models.YourModel).filter(models.YourModel.id == id).first()


def get_multi(
    db: Session, *, skip: int = 0, limit: int = 100
) -> List[models.YourModel]:
    """
    Get multiple items with pagination.

    Args:
        db: Database session
        skip: Number of items to skip
        limit: Maximum number of items to return

    Returns:
        List of items
    """
    return db.query(models.YourModel).offset(skip).limit(limit).all()


def create(db: Session, *, obj_in: schemas.${FEATURE_CLASS}Create) -> models.YourModel:
    """
    Create a new item.

    Args:
        db: Database session
        obj_in: Create schema with item data

    Returns:
        Created item
    """
    db_obj = models.YourModel(**obj_in.dict())
    db.add(db_obj)
    db.commit()
    db.refresh(db_obj)
    return db_obj


def update(
    db: Session, *, db_obj: models.YourModel, obj_in: schemas.${FEATURE_CLASS}Update
) -> models.YourModel:
    """
    Update an item.

    Args:
        db: Database session
        db_obj: Existing item to update
        obj_in: Update schema with new data

    Returns:
        Updated item
    """
    update_data = obj_in.dict(exclude_unset=True)

    for field, value in update_data.items():
        setattr(db_obj, field, value)

    db.add(db_obj)
    db.commit()
    db.refresh(db_obj)
    return db_obj


def delete(db: Session, *, id: int) -> Optional[models.YourModel]:
    """
    Delete an item.

    Args:
        db: Database session
        id: Item ID

    Returns:
        Deleted item or None if not found
    """
    obj = db.query(models.YourModel).filter(models.YourModel.id == id).first()
    if obj:
        db.delete(obj)
        db.commit()
    return obj
EOF

# Create service.py
cat > "$FEATURE_DIR/service.py" << EOF
"""Business logic for $FEATURE_NAME feature."""

from typing import List, Optional

from sqlalchemy.orm import Session
import structlog

from backend.app.features.$FEATURE_NAME import crud, models, schemas

# Set up structured logging
logger = structlog.get_logger(__name__)


# Example service functions - adjust based on your business logic
def get_item(db: Session, id: int) -> Optional[models.YourModel]:
    """
    Get an item by ID.

    Args:
        db: Database session
        id: Item ID

    Returns:
        Item or None if not found
    """
    logger.info("Fetching item", id=id)
    return crud.get(db, id)


def list_items(
    db: Session, *, skip: int = 0, limit: int = 100
) -> List[models.YourModel]:
    """
    List items with pagination.

    Args:
        db: Database session
        skip: Number of items to skip
        limit: Maximum number of items to return

    Returns:
        List of items
    """
    logger.info("Listing items", skip=skip, limit=limit)
    return crud.get_multi(db, skip=skip, limit=limit)


def create_item(
    db: Session, *, item_in: schemas.${FEATURE_CLASS}Create
) -> models.YourModel:
    """
    Create a new item.

    Args:
        db: Database session
        item_in: Create schema with item data

    Returns:
        Created item
    """
    logger.info("Creating item")
    return crud.create(db, obj_in=item_in)


def update_item(
    db: Session, *, id: int, item_in: schemas.${FEATURE_CLASS}Update
) -> Optional[models.YourModel]:
    """
    Update an item.

    Args:
        db: Database session
        id: Item ID
        item_in: Update schema with new data

    Returns:
        Updated item or None if not found
    """
    logger.info("Updating item", id=id)
    item = crud.get(db, id)
    if not item:
        return None
    return crud.update(db, db_obj=item, obj_in=item_in)


def delete_item(db: Session, *, id: int) -> Optional[models.YourModel]:
    """
    Delete an item.

    Args:
        db: Database session
        id: Item ID

    Returns:
        Deleted item or None if not found
    """
    logger.info("Deleting item", id=id)
    return crud.delete(db, id=id)
EOF

# Create endpoints.py
cat > "$FEATURE_DIR/endpoints.py" << EOF
"""API endpoints for $FEATURE_NAME feature."""

from typing import List

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from sqlalchemy.orm import Session

from backend.app.core.db import get_db
from backend.app.features.$FEATURE_NAME import schemas, service

router = APIRouter(prefix="/$FEATURE_NAME", tags=["${FEATURE_CLASS}"])


@router.get("/", response_model=List[schemas.${FEATURE_CLASS}Out])
def list_items(
    db: Session = Depends(get_db),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=100),
):
    """
    List items with pagination.
    """
    return service.list_items(db, skip=skip, limit=limit)


@router.post("/", response_model=schemas.${FEATURE_CLASS}Out)
def create_item(
    item_in: schemas.${FEATURE_CLASS}Create,
    db: Session = Depends(get_db),
):
    """
    Create a new item.
    """
    return service.create_item(db, item_in=item_in)


@router.get("/{id}", response_model=schemas.${FEATURE_CLASS}Out)
def get_item(
    id: int = Path(..., ge=1),
    db: Session = Depends(get_db),
):
    """
    Get an item by ID.
    """
    item = service.get_item(db, id)
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


@router.put("/{id}", response_model=schemas.${FEATURE_CLASS}Out)
def update_item(
    item_in: schemas.${FEATURE_CLASS}Update,
    id: int = Path(..., ge=1),
    db: Session = Depends(get_db),
):
    """
    Update an item.
    """
    item = service.update_item(db, id=id, item_in=item_in)
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


@router.delete("/{id}", response_model=schemas.${FEATURE_CLASS}Out)
def delete_item(
    id: int = Path(..., ge=1),
    db: Session = Depends(get_db),
):
    """
    Delete an item.
    """
    item = service.delete_item(db, id=id)
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item
EOF

# Create tasks.py if needed
cat > "$FEATURE_DIR/tasks.py" << EOF
"""Async tasks for $FEATURE_NAME feature."""

from celery import shared_task
import structlog

logger = structlog.get_logger(__name__)


@shared_task
def example_task(param: str) -> str:
    """
    Example task for $FEATURE_NAME feature.

    Args:
        param: Example parameter

    Returns:
        Result message
    """
    logger.info("Running example task", param=param)
    # Implement your task logic here
    return f"Task completed with param: {param}"
EOF

# Create test files
mkdir -p "$FEATURE_DIR/tests/crud"
mkdir -p "$FEATURE_DIR/tests/routes"

# Create test_crud.py
cat > "$FEATURE_DIR/tests/crud/test_crud.py" << EOF
"""Tests for $FEATURE_NAME CRUD operations."""

import pytest
from sqlalchemy.orm import Session

from backend.app.features.$FEATURE_NAME import crud, models, schemas


# Example test - adjust based on your models and CRUD operations
def test_create_item(db: Session) -> None:
    """Test creating an item."""
    name = "Test Item"
    description = "Test Description"
    item_in = schemas.${FEATURE_CLASS}Create(name=name, description=description)
    item = crud.create(db, obj_in=item_in)
    assert item.name == name
    assert item.description == description
    assert item.id is not None
EOF

# Create test_endpoints.py
cat > "$FEATURE_DIR/tests/routes/test_endpoints.py" << EOF
"""Tests for $FEATURE_NAME API endpoints."""

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from backend.app.main import app
from backend.app.features.$FEATURE_NAME import crud, schemas


client = TestClient(app)


# Example test - adjust based on your endpoints
def test_create_item(db: Session) -> None:
    """Test creating an item via the API."""
    data = {"name": "Test via API", "description": "Created from test"}
    response = client.post("/$FEATURE_NAME/", json=data)
    assert response.status_code == 200
    content = response.json()
    assert content["name"] == data["name"]
    assert content["description"] == data["description"]
    assert "id" in content
EOF

echo "✅ Feature '$FEATURE_NAME' successfully created at $FEATURE_DIR"
echo "Next steps:"
echo "  1. Update models.py with your database models"
echo "  2. Update schemas.py with your Pydantic schemas"
echo "  3. Adjust CRUD operations in crud.py as needed"
echo "  4. Implement business logic in service.py"
echo "  5. Customize endpoints in endpoints.py"
echo "  6. Add tests in tests/ directory"
echo "  7. Run 'alembic revision --autogenerate -m \"Add $FEATURE_NAME feature\"'"
echo "  8. Apply migration with 'alembic upgrade head'"
echo "  9. Test your API with 'uvicorn backend.app.main:app --reload'"
