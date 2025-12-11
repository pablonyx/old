# export LOCAL_DEV=false; export CONTAINER_MODE=docker; export WARM_POOL_SIZE=5;

from functools import lru_cache
from typing import Any, List, Optional

from pydantic import Field, PositiveInt
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Application configuration
    ENV: str = Field(default="development", validation_alias="ENV")
    LOCAL_DEV: bool = Field(default=True, validation_alias="LOCAL_DEV")

    # Logging configuration
    LOG_LEVEL: str = Field(default="INFO", validation_alias="LOG_LEVEL")
    LOG_TO_FILE: bool = Field(default=False, validation_alias="LOG_TO_FILE")
    LOG_FILE: str = Field(default="backend.log", validation_alias="LOG_FILE")

    # Web/API configuration
    ALLOWED_DOMAINS: List[str] = [
        "withkeystone.com",
        "gmail.com",
        "onyx.app",
    ]
    ALLOWED_EMAILS: List[str] = ["pablo@withkeystone.com"]

    APP_URL: str = Field(default="http://localhost:3000", validation_alias="APP_URL")
    FRONTEND_ORIGIN: str = Field(
        default="http://localhost:3000", validation_alias="FRONTEND_ORIGIN"
    )
    COOKIE_PASSWORD: str = Field(
        default="",
        validation_alias="WORKOS_COOKIE_PASSWORD",
    )

    # Database configuration
    DATABASE_URL: str = Field(
        "postgresql://postgres:postgres@localhost:5432/keystone_dev",
        validation_alias="DATABASE_URL",
    )

    # Redis configuration
    REDIS_URL: str = Field(
        default="redis://localhost:6379/0", validation_alias="REDIS_URL"
    )
    REDIS_MAX_CONNECTIONS: int = Field(
        default=100, validation_alias="REDIS_MAX_CONNECTIONS"
    )

    # Metrics
    ENABLE_METRICS: bool = False
    METRICS_PORT: int = 8081

    # Celery DLQ (Dead Letter Queue)
    CELERY_DLQ_ENABLED: bool = False
    CELERY_DLQ_TTL: PositiveInt = 86400  # 24 hours

    # Default URLs
    DEFAULT_CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    DEFAULT_CELERY_RESULT_BACKEND: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: Optional[str] = Field(
        default=None, validation_alias="CELERY_BROKER_URL"
    )
    CELERY_RESULT_BACKEND: Optional[str] = Field(
        default=None, validation_alias="CELERY_RESULT_BACKEND"
    )

    # Email configuration
    SENDGRID_API_KEY: Optional[str] = Field(
        default=None, validation_alias="SENDGRID_API_KEY"
    )
    RESEND_API_KEY: Optional[str] = Field(
        default=None, validation_alias="RESEND_API_KEY"
    )
    EMAIL_FROM_ADDRESS: str = Field(
        "noreply@keystone-tests.com", validation_alias="EMAIL_FROM_ADDRESS"
    )
    EMAIL_FROM_NAME: str = Field(
        default="Keystone Tests", validation_alias="EMAIL_FROM_NAME"
    )
    # Resend-specific domain configuration
    RESEND_EMAIL_DOMAIN: str = Field(
        default="mail.withkeystone.com", validation_alias="RESEND_EMAIL_DOMAIN"
    )
    EMAIL_ALERTS_ENABLED: bool = Field(
        default=False, validation_alias="EMAIL_ALERTS_ENABLED"
    )
    EMAIL_ALERTS_ORG_ID: Optional[int] = Field(
        default=None, validation_alias="EMAIL_ALERTS_ORG_ID"
    )

    # Runner configuration
    RUNNER_IMAGE: str = "runner:latest"
    S3_BUCKET: str = "keystone-runs-prod"
    S3_REGION: str = "us-west-1"
    S3_PROFILE_PHOTOS_BUCKET: str = Field(
        default="keystone-profile-photos-prod",
        validation_alias="S3_PROFILE_PHOTOS_BUCKET",
    )
    RUN_TIMEOUT: int = 300  # 5 minutes

    # Runner authentication
    RUNNER_API_KEY: Optional[str] = Field(
        default="1234567890", validation_alias="RUNNER_API_KEY"
    )
    RUNNER_AUTH_ENABLED: bool = Field(
        default=False, validation_alias="RUNNER_AUTH_ENABLED"
    )
    RUNNER_VERSION: str = "v2"
    # Field(default="v2", validation_alias="RUNNER_VERSION")

    # WorkOS configuration
    WORKOS_API_KEY: str = Field(
        default="",
        validation_alias="WORKOS_API_KEY",
    )
    WORKOS_CLIENT_ID: str = Field(
        default="", validation_alias="WORKOS_CLIENT_ID"
    )
    WORKOS_REDIRECT_URI: str = Field(
        "http://localhost:8000/callback", validation_alias="WORKOS_REDIRECT_URI"
    )

    # Linear Integration configuration
    LINEAR_CLIENT_ID: Optional[str] = Field(
        default=None, validation_alias="LINEAR_CLIENT_ID"
    )
    LINEAR_CLIENT_SECRET: Optional[str] = Field(
        default=None, validation_alias="LINEAR_CLIENT_SECRET"
    )
    LINEAR_REDIRECT_URI: str = Field(
        "http://localhost:8000/api/v1/auth/linear/callback",
        validation_alias="LINEAR_REDIRECT_URI",
    )

    # Slack Integration configuration
    SLACK_CLIENT_ID: Optional[str] = Field(
        default=None, validation_alias="SLACK_CLIENT_ID"
    )
    SLACK_CLIENT_SECRET: Optional[str] = Field(
        default=None, validation_alias="SLACK_CLIENT_SECRET"
    )
    SLACK_REDIRECT_URI: str = Field(
        "http://localhost:8000/api/v1/auth/slack/callback",
        validation_alias="SLACK_REDIRECT_URI",
    )

    # GitHub Integration configuration
    GITHUB_WEBHOOK_SECRET: Optional[str] = Field(
        default=None, validation_alias="GITHUB_WEBHOOK_SECRET"
    )
    GITHUB_APP_ID: Optional[str] = Field(default=None, validation_alias="GITHUB_APP_ID")
    GITHUB_APP_PRIVATE_KEY: Optional[str] = Field(
        default=None, validation_alias="GITHUB_APP_PRIVATE_KEY"
    )

    FRONTEND_URL: str = Field(
        default="http://localhost:3000", validation_alias="FRONTEND_URL"
    )

    # Storage configuration
    S3_ENDPOINT_URL: Optional[str] = Field(
        default=None, validation_alias="S3_ENDPOINT_URL"
    )
    AWS_ACCESS_KEY_ID: Optional[str] = Field(
        default=None, validation_alias="AWS_ACCESS_KEY_ID"
    )
    AWS_SECRET_ACCESS_KEY: Optional[str] = Field(
        default=None, validation_alias="AWS_SECRET_ACCESS_KEY"
    )
    AWS_SESSION_TOKEN: Optional[str] = Field(
        default=None, validation_alias="AWS_SESSION_TOKEN"
    )
    AWS_REGION: Optional[str] = Field(
        default="us-west-1", validation_alias="AWS_REGION"
    )
    AWS_ECS_REGION: Optional[str] = Field(
        default="us-west-1", validation_alias="AWS_ECS_REGION"
    )

    # S3 bucket names
    ARTIFACTS_BUCKET: str = Field(
        default="keystone-artifacts", validation_alias="ARTIFACTS_BUCKET"
    )
    DATASETS_BUCKET: str = Field(
        default="keystone-datasets", validation_alias="DATASETS_BUCKET"
    )
    MODELS_BUCKET: str = Field(
        default="keystone-models", validation_alias="MODELS_BUCKET"
    )
    NOT_REGISTERED_REDIRECT_URL: str = Field(
        default="https://tally.so/r/mZK42v",
        validation_alias="NOT_REGISTERED_REDIRECT_URL",
    )

    # S3 folder prefixes

    # Container configuration
    CONTAINER_MODE: str = Field(default="docker", validation_alias="CONTAINER_MODE")
    API_PUBLIC_HOST: str = Field(
        default="api.withkeystone.com", validation_alias="API_PUBLIC_HOST"
    )
    DEVTOOLS_SCHEME: str = Field(default="http", validation_alias="DEVTOOLS_SCHEME")

    # OpenAI configuration
    OPENAI_API_KEY: str = Field(default="", validation_alias="OPENAI_API_KEY")
    BACKEND_URL: str = Field(
        default="https://api.withkeystone.com", validation_alias="BACKEND_URL"
    )

    # Claude configuration
    CLAUDE_API_KEY: str = Field(
        default="",
        validation_alias="CLAUDE_API_KEY",
    )
    ANTHROPIC_API_KEY: str = Field(
        default="",
        validation_alias="ANTHROPIC_API_KEY",
    )

    # Container requirements (for ECS)
    CLUSTER: Optional[str] = Field(default=None, validation_alias="CLUSTER")
    FARGATE_SUBNET: Optional[str] = Field(
        default="subnet-0c244a738cc82d826", validation_alias="FARGATE_SUBNET"
    )
    FARGATE_SG: Optional[str] = Field(
        default="sg-0ef1e80c90827cd68", validation_alias="FARGATE_SG"
    )
    ENABLE_TASK_POOLING: bool = Field(
        default=False, validation_alias="ENABLE_TASK_POOLING"
    )
    RUNNER_TASK_DEF: str = Field(
        default="test-runner", validation_alias="RUNNER_TASK_DEF"
    )
    RUNNER_SUBNET_IDS: str = Field(
        default="subnet-0c244a738cc82d826", validation_alias="RUNNER_SUBNET_IDS"
    )
    RUNNER_SECURITY_GROUP_ID: str = Field(
        default="sg-0ef1e80c90827cd68", validation_alias="RUNNER_SECURITY_GROUP_ID"
    )
    BACKGROUND_VCPU_HEADROOM: float = Field(
        default=2.0,
        validation_alias="BACKGROUND_VCPU_HEADROOM",
        description="vCPUs to reserve for interactive runs when background workers launch tasks",
    )

    # Warm pool settings
    WARM_POOL_GRACE_PERIOD: int = 30  # seconds to wait for warm runner to connect
    WARM_POOL_CHECK_INTERVAL: float = 0.5  # seconds between connection checks
    WARM_POOL_SIZE: int = (
        3  # Reduced from 5 to prevent vCPU exhaustion (each runner uses 0.5 vCPUs)
    )
    WARM_POOL_MAX_AGE: int = (
        900  # 15 minutes max lifetime for runners (reduced from 20)
    )

    # Pool Manager settings
    POOL_MANAGER_ENABLED: bool = Field(
        default=True, validation_alias="POOL_MANAGER_ENABLED"
    )
    POOL_TARGET_IDLE: int = Field(default=3, validation_alias="POOL_TARGET_IDLE")
    POOL_MAX_IDLE: int = Field(default=6, validation_alias="POOL_MAX_IDLE")
    POOL_MIN_IDLE: int = Field(default=1, validation_alias="POOL_MIN_IDLE")
    POOL_ROLL_OUT_BATCH: int = Field(default=2, validation_alias="POOL_ROLL_OUT_BATCH")
    AWS_VCPU_LIMIT: float = Field(default=30.0, validation_alias="AWS_VCPU_LIMIT")

    # Add this with other environment variables
    LLM_LOG_DIR: Optional[str] = Field(default=None, validation_alias="LLM_LOG_DIR")
    ENABLE_LLM_LOGGING: bool = Field(
        default=False, validation_alias="ENABLE_LLM_LOGGING"
    )
    JWT_SECRET: str = Field(default="secret", validation_alias="JWT_SECRET")

    # Email testing infrastructure configuration
    EMAIL_TEST_DOMAIN: str = Field(
        default="withkeystonemail.com", validation_alias="EMAIL_TEST_DOMAIN"
    )
    EMAIL_WEBHOOK_SECRET: Optional[str] = Field(
        default=None, validation_alias="EMAIL_WEBHOOK_SECRET"
    )
    EMAIL_TTL_HOURS: int = Field(default=24, validation_alias="EMAIL_TTL_HOURS")
    EMAIL_MAX_SIZE_MB: int = Field(default=10, validation_alias="EMAIL_MAX_SIZE_MB")
    EMAIL_RATE_LIMIT_PER_HOUR: int = Field(
        default=100, validation_alias="EMAIL_RATE_LIMIT_PER_HOUR"
    )

    # AI Test Generation
    FEATURE_FLAG_AI_TEST_GEN: bool = Field(
        default=True, validation_alias="FEATURE_FLAG_AI_TEST_GEN"
    )
    DEFAULT_BASE_URL: str = Field(
        default="http://localhost:3000", validation_alias="DEFAULT_BASE_URL"
    )

    # AI Failover Configuration
    ENABLE_AI_FAILOVER: bool = Field(
        default=False, validation_alias="ENABLE_AI_FAILOVER"
    )
    AI_FAILOVER_MAX_ATTEMPTS: int = Field(
        default=3, validation_alias="AI_FAILOVER_MAX_ATTEMPTS"
    )
    AI_FAILOVER_COOLDOWN_MINUTES: int = Field(
        default=5, validation_alias="AI_FAILOVER_COOLDOWN_MINUTES"
    )

    # Sentry Configuration
    SENTRY_DSN: Optional[str] = Field(default=None, validation_alias="SENTRY_DSN")
    SENTRY_TRACES_SAMPLE_RATE: float = Field(
        default=0.1, validation_alias="SENTRY_TRACES_SAMPLE_RATE"
    )
    SENTRY_PROFILES_SAMPLE_RATE: float = Field(
        default=0.1, validation_alias="SENTRY_PROFILES_SAMPLE_RATE"
    )
    RELEASE_VERSION: Optional[str] = Field(
        default=None, validation_alias="RELEASE_VERSION"
    )
    ENVIRONMENT: str = Field(default="development", validation_alias="ENVIRONMENT")
    SERVER_NAME: Optional[str] = Field(default=None, validation_alias="SERVER_NAME")
    DEBUG: bool = Field(default=False, validation_alias="DEBUG")

    DISABLED_AUTH: bool = Field(default=False, validation_alias="DISABLED_AUTH")

    # Auth context caching settings
    AUTH_CONTEXT_TTL_HOURS: int = Field(
        default=24, validation_alias="AUTH_CONTEXT_TTL_HOURS"
    )
    AUTH_CONTEXT_ENCRYPTION_KEY: Optional[str] = Field(
        default=None, validation_alias="AUTH_CONTEXT_ENCRYPTION_KEY"
    )

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        # Derived values
        if not self.CELERY_BROKER_URL:
            self.CELERY_BROKER_URL = self.REDIS_URL
        if not self.CELERY_RESULT_BACKEND:
            self.CELERY_RESULT_BACKEND = self.REDIS_URL

        # Force lowercase for case-insensitive settings
        self.CONTAINER_MODE = (
            self.CONTAINER_MODE.lower() if self.CONTAINER_MODE else "docker"
        )

    OVERRIDEN_USER_EMAIL: Optional[str] = Field(
        default=None, validation_alias="OVERRIDEN_USER_EMAIL"
    )
    API_KEY_OVERRIDE: Optional[str] = Field(
        default="api_key", validation_alias="API_KEY_OVERRIDE"
    )
    API_BASE_URL: Optional[str] = Field(default=None, validation_alias="API_BASE_URL")
    ADMIN_EMAIL: Optional[str] = Field(
        default="pablo+admin@withkeystone.com", validation_alias="ADMIN_EMAIL"
    )

    class Config:
        case_sensitive = True
        env_file = ".env"


@lru_cache()
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
