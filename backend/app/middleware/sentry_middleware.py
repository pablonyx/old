from typing import Awaitable, Callable

import sentry_sdk
from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response


class SentryMiddleware(BaseHTTPMiddleware):
    """Middleware to enhance Sentry error tracking with request context."""

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        """Add request context to Sentry scope."""
        with sentry_sdk.configure_scope() as scope:
            # Add request info
            scope.set_context(
                "request",
                {
                    "url": str(request.url),
                    "method": request.method,
                    "headers": dict(request.headers),
                    "client": request.client.host if request.client else None,
                },
            )

            # Add user context if available
            if hasattr(request.state, "user") and request.state.user:
                user = request.state.user
                scope.set_user(
                    {
                        "id": user.id,
                        "email": user.email,
                        "username": user.email.split("@")[0],
                    }
                )

                # Add organization context
                if hasattr(user, "organization_id"):
                    scope.set_context(
                        "organization",
                        {
                            "id": user.organization_id,
                        },
                    )

            # Set transaction name
            if request.url.path != "/":
                scope.set_transaction_name(
                    f"{request.method} {request.url.path}", source="route"
                )

        # Process the request
        response = await call_next(request)
        return response
