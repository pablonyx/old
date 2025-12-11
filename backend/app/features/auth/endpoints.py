from fastapi import APIRouter
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, EmailStr

from backend.app.core import settings
from backend.app.workos_client import workos

router = APIRouter(prefix="/auth", tags=["Auth Custom"])


class MagicAuthRequest(BaseModel):
    email: EmailStr


class MagicAuthResponse(BaseModel):
    sent: bool


@router.get("/google")
async def google_login() -> RedirectResponse:
    """Initiate Google OAuth login flow."""
    url = workos.user_management.get_authorization_url(
        provider="GoogleOAuth",
        redirect_uri=settings.WORKOS_REDIRECT_URI,
    )
    return RedirectResponse(url)


# @router.post("/magic", response_model=MagicAuthResponse)
# async def magic_start(req: MagicAuthRequest):
#     url = workos.user_management.get_authorization_url(
#         provider="authkit",
#         prompt="magic_auth",                 # tells AuthKit to show Magic-Auth flow
#         email=req.email,                     # pre-fills the email box
#         redirect_uri=settings.WORKOS_REDIRECT_URI,
#     )
#     return RedirectResponse(url)            # 307/302 back to WorkOS
# @router.post("/magic", response_model=MagicAuthResponse)
# async def magic_start(req: MagicAuthRequest):
#     # 1) Create a passwordless session
#     session = workos.passwordless.create_session(
#         email=req.email,
#         type="MagicLink",
#         redirect_uri=settings.WORKOS_REDIRECT_URI,
#     )

#     # 2) Let WorkOS e-mail the link (or omit & send session.link yourself)
#     workos.passwordless.send_session(session.id)


#     return MagicAuthResponse(sent=True)
@router.get("/magic")  # GET because we don't supply email here
async def magic_auth() -> RedirectResponse:
    url = workos.user_management.get_authorization_url(
        provider="authkit",
        prompt="magic_auth",  # <- key flag
        redirect_uri=settings.WORKOS_REDIRECT_URI,
    )
    return RedirectResponse(url, status_code=302)
