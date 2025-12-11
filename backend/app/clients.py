"""
API Client initialization module.

This module provides singleton instances of API clients used throughout the application.
Clients are initialized once and reused to improve performance and resource management.
"""

from typing import Optional

import structlog
from anthropic import AsyncAnthropic
from openai import AsyncOpenAI

from backend.app.core import settings

logger = structlog.get_logger(__name__)


class AnthropicClient:
    """Singleton wrapper for Anthropic client with proper error handling."""

    _instance: Optional[AsyncAnthropic] = None

    @classmethod
    def get_client(cls) -> Optional[AsyncAnthropic]:
        """Get or create the Anthropic client instance."""
        if cls._instance is None:
            if not settings.CLAUDE_API_KEY:  # Match the env var used in service.py
                logger.warning("CLAUDE_API_KEY not found in environment variables")
                return None

            try:
                cls._instance = AsyncAnthropic(
                    api_key=settings.CLAUDE_API_KEY,
                    timeout=30.0,
                    max_retries=2,
                    # Best practice: Set a custom user agent
                    default_headers={
                        "anthropic-beta": "messages-2023-12-15",
                        "user-agent": "keystone-platform/1.0",
                    },
                )
                logger.info("Anthropic client initialized successfully")
            except Exception as e:
                logger.error("Failed to initialize Anthropic client", error=str(e))
                return None

        return cls._instance

    @classmethod
    def reset(cls) -> None:
        """Reset the client instance (useful for testing)."""
        cls._instance = None


class OpenAIClient:
    """Singleton wrapper for OpenAI client with proper error handling."""

    _instance: Optional[AsyncOpenAI] = None

    @classmethod
    def get_client(cls) -> Optional[AsyncOpenAI]:
        """Get or create the OpenAI client instance."""
        if cls._instance is None:
            if not settings.OPENAI_API_KEY:
                logger.warning("OPENAI_API_KEY not found in environment variables")
                return None

            try:
                cls._instance = AsyncOpenAI(
                    api_key=settings.OPENAI_API_KEY,
                    timeout=30.0,
                    max_retries=2,
                    # Add custom headers
                    default_headers={
                        "user-agent": "keystone-platform/1.0",
                    },
                )
                logger.info("OpenAI client initialized successfully")
            except Exception as e:
                logger.error("Failed to initialize OpenAI client", error=str(e))
                return None

        return cls._instance

    @classmethod
    def reset(cls) -> None:
        """Reset the client instance (useful for testing)."""
        cls._instance = None


# Export convenient accessor functions
def get_anthropic_client() -> Optional[AsyncAnthropic]:
    """Get the initialized Anthropic client."""
    return AnthropicClient.get_client()


def get_openai_client() -> Optional[AsyncOpenAI]:
    """Get the initialized OpenAI client."""
    return OpenAIClient.get_client()


# For backward compatibility and convenience
# These will create client instances on module import
anthropic = get_anthropic_client
openai = get_openai_client
