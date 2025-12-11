"""
Middleware for logging HTTP requests and responses.
"""

import time
from typing import Awaitable, Callable

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from backend.app.core.category_logger import LogCategory, get_logger

logger = get_logger(__name__)


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    """
    Middleware that logs incoming HTTP requests and their responses.

    Logs:
    - Request path
    - Request method
    - Client IP
    - Status code
    - Processing time

    Note: We don't log request bodies or response content to avoid
    sensitive data being logged.
    """

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        start_time = time.time()

        # Extract request details
        path = request.url.path
        method = request.method
        client_ip = request.client.host if request.client else "unknown"

        try:
            # Process the request
            response = await call_next(request)

            # Calculate request processing time
            process_time = time.time() - start_time

            # Log successful request
            logger.info(
                "Request completed",
                category=LogCategory.API,
                method=method,
                path=path,
                client_ip=client_ip,
                status_code=response.status_code,
                duration_seconds=process_time,
            )

            return response

        except Exception as e:
            # Calculate request processing time even for exceptions
            process_time = time.time() - start_time

            # Log failed request
            logger.error(
                "Request failed",
                category=LogCategory.API,
                method=method,
                path=path,
                client_ip=client_ip,
                error=str(e),
                duration_seconds=process_time,
            )

            # Re-raise the exception to be handled by FastAPI
            raise
