from typing import Any, Dict

from fastapi import APIRouter, Depends, Form, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.app.core.s3_service import s3_service
from backend.app.db.session import get_db
from backend.app.dependencies import get_current_user
from backend.app.features.users import crud as user_crud
from backend.app.features.users.schemas import SessionResponse, UserPublic, UserUpdate

router = APIRouter(tags=["profile"])


@router.get("/me", response_model=Dict[str, Any])
async def get_current_user_profile(
    user_data: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Get current user profile and organizations"""
    user = user_data.user

    # Convert to dict for response
    user_dict = {
        "id": user.id,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "profile_picture_url": user.profile_picture_url,
        "default_org_id": user.default_org_id,
    }

    return {
        "user": user_dict,
        "memberships": user_data.memberships,
        "current_org": user_data.current_org
        and {
            "id": user_data.current_org.id,
            "name": user_data.current_org.name,
            "slug": user_data.current_org.slug,
            "logo_url": user_data.current_org.logo_url,
        },
    }


@router.patch("/me", response_model=UserPublic)
async def update_current_user(
    user_update: UserUpdate,
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    """Update current user profile"""
    user = user_data.user
    updated_user = user_crud.update_user(db, user.id, user_update)

    if not updated_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    return UserPublic.from_orm(updated_user)


@router.post("/me/upload-image", response_model=Dict[str, str])
async def upload_profile_image(
    request: Request,
    data: str = Form(...),
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    """Upload a profile image as base64 data URL to S3"""
    # Ensure we're getting a data URL
    if not data.startswith("data:image/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid data URL format",
        )

    # Upload to S3
    user = user_data.user
    success, image_url, error = s3_service.upload_profile_image(user.id, data)

    if not success:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=error or "Failed to upload image to S3",
        )

    # Update the user's profile image URL
    user_update = UserUpdate(profile_picture_url=image_url)
    user_crud.update_user(db, user.id, user_update)

    # Return the URL
    return {"url": image_url}


@router.post("/me/switch-organization", response_model=Dict[str, str])
def switch_organization(
    org_id: int,
    db: Session = Depends(get_db),
    current_user_data: SessionResponse = Depends(get_current_user),
) -> Dict[str, str]:
    """Switch the current organization"""
    user = current_user_data.user
    user_crud.switch_organization(db, user.id, org_id)

    return {"message": "Organization switched successfully"}
