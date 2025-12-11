import base64
from datetime import datetime

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.config import settings
from backend.app.features.users.schemas import SessionUser
from backend.app.utils.email_resend import send_resend_email

from .schemas import FeedbackCreate

logger = get_logger(__name__)


class FeedbackService:
    async def send_feedback_email(
        self, user: SessionUser, data: FeedbackCreate
    ) -> None:
        try:
            # Determine subject based on type
            subject = f"[{data.type.capitalize()}] from {user.email}"

            # Format console errors if any
            console_errors_html = ""
            if data.console_errors:
                console_errors_html = """
                <div style="background-color: #fff; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
                    <h3 style="margin-top: 0; color: #dc2626;">Console Errors</h3>
                    <div style="font-family: monospace; font-size: 12px; background-color: #fef2f2; padding: 15px; border-radius: 4px; overflow-x: auto;">
                """
                for error in data.console_errors[-10:]:  # Last 10 errors
                    console_errors_html += f'<div style="margin-bottom: 8px;"><span style="color: #6b7280;">[{error.timestamp}]</span> {error.message}</div>'
                console_errors_html += """
                    </div>
                </div>
                """

            # Create email content
            html_content = f"""
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background-color: #000; color: #fff; padding: 20px; border-radius: 8px 8px 0 0;">
                    <h2 style="margin: 0;">User {data.type.capitalize()} Report</h2>
                </div>

                <div style="background-color: #f5f5f5; padding: 30px;">
                    <div style="background-color: #fff; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
                        <h3 style="margin-top: 0;">User Information</h3>
                        <p style="margin: 5px 0;"><strong>Email:</strong> {user.email}</p>
                        <p style="margin: 5px 0;"><strong>User ID:</strong> {user.id}</p>
                        <p style="margin: 5px 0;"><strong>Organization ID:</strong> {getattr(user, 'organization_id', 'N/A')}</p>
                    </div>

                    <div style="background-color: #fff; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
                        <h3 style="margin-top: 0;">{data.type.capitalize()} Message</h3>
                        <p style="white-space: pre-wrap; margin: 0;">{data.message}</p>
                    </div>

                    <div style="background-color: #fff; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
                        <h3 style="margin-top: 0;">Context</h3>
                        <p style="margin: 5px 0;"><strong>Page URL:</strong> <a href="{data.context.url}" style="color: #2563eb;">{data.context.url}</a></p>
                        <p style="margin: 5px 0;"><strong>Browser:</strong> {data.context.user_agent[:100]}...</p>
                        <p style="margin: 5px 0;"><strong>Viewport:</strong> {data.context.viewport}</p>
                        <p style="margin: 5px 0;"><strong>Timestamp:</strong> {data.context.timestamp}</p>
                    </div>

                    {console_errors_html}
                </div>
            </div>
            """

            # Handle screenshot attachment
            attachments = []
            if data.screenshot:
                try:
                    # Remove data URL prefix
                    if data.screenshot.startswith("data:image"):
                        base64_data = data.screenshot.split(",")[1]
                    else:
                        base64_data = data.screenshot

                    # Decode base64 to bytes
                    base64.b64decode(base64_data)

                    attachments.append(
                        {
                            "filename": f"screenshot_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png",
                            "content": base64_data,
                            "type": "image/png",
                        }
                    )
                except Exception as e:
                    logger.error(
                        "Failed to process screenshot",
                        category=LogCategory.INTEGRATION,
                        error=str(e),
                    )

            # Send using your existing Resend integration
            admin_email = settings.ADMIN_EMAIL

            await send_resend_email(
                to_email=admin_email,
                subject=subject,
                html_content=html_content,
                from_email=None,  # Let it default to noreply@{RESEND_EMAIL_DOMAIN}
                from_name="Keystone Feedback",
                attachments=attachments,
            )

            logger.info(
                "Feedback email sent",
                category=LogCategory.INTEGRATION,
                user_email=user.email,
                feedback_type=data.type,
            )

        except Exception as e:
            logger.error(
                "Failed to send feedback email",
                category=LogCategory.INTEGRATION,
                error=str(e),
            )
            raise
