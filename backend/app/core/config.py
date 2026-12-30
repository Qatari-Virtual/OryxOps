import os
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_ROOT_DIR = _BACKEND_DIR.parent


class Settings(BaseSettings):
    database_url: str = "mysql+aiomysql://root:@localhost:3306/u848011415_qatari"
    ca_database_url: str = ""
    secret_key: str = "change-me-in-production"
    access_token_expire_minutes: int = 10080
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000,https://live.qatarivirtual.com,https://live.qatarivirtual.xyz"

    if_api_base_url: str = "https://api.infiniteflight.com/public/v3"
    if_redirect_uri: str = ""
    if_api_key: str = ""
    chartfox_api_token: str = ""
    oryxgate_base_url: str = "https://oryxgate.qatarivirtual.com/api/v1"
    oryxgate_api_token: str = ""

    # Hours a pilot has to take off after booking 2 legs. Flights open for booking 1 hour
    # less than this before departure, so 1 would leave nothing to book.
    takeoff_deadline_hours: int = Field(default=6, ge=2)
    # How often expired deadlines are enforced; 0 turns enforcement off.
    takeoff_guard_interval_seconds: int = Field(default=60, ge=0)
    # Aircraft a pilot can hold at once. Keep it the same as Oryxie's MAX_BOOKED_AIRCRAFT.
    max_booked_aircraft: int = Field(default=3, ge=1)

    sso_issuer: str = "https://auth.qatarivirtual.com"
    sso_client_id: str = ""
    sso_client_secret: str = ""
    sso_redirect_uri: str = ""
    sso_frontend_url: str = ""
    sso_session_minutes: int = 480

    model_config = {
        "env_file": (
            str(_BACKEND_DIR / ".env"),
            str(_ROOT_DIR / ".env"),
            ".env",
            "../.env",
        ),
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }


settings = Settings()
