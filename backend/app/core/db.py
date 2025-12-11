from typing import Generator

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

# Create the SQLAlchemy engine with optimized pool size for production
engine = create_engine(
    settings.DATABASE_URL,
    echo=False,
    future=True,
    pool_size=50,  # Increased for production load
    max_overflow=100,  # Increased for burst capacity
    pool_timeout=30,  # Same as default
    pool_recycle=1800,  # Recycle connections after 30 minutes
    pool_pre_ping=True,  # Test connections before using them
    # Additional connection pool settings for stability
    connect_args={
        "connect_timeout": 10,
        "options": "-c statement_timeout=30000",  # 30 second statement timeout
    }
    if "postgresql" in settings.DATABASE_URL
    else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


# Declarative base for models with proper typing
class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    """
    Dependency function that creates a new SQLAlchemy Session that will be used in a single request,
    and then closes it once the request is finished.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_engine() -> Engine:
    """
    Returns the SQLAlchemy engine instance.
    """
    return engine
