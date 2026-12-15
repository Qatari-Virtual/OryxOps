from datetime import datetime, timedelta, timezone

import jwt as pyjwt

from app.core.config import settings

ALGORITHM = "HS256"


def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.access_token_expire_minutes)
    )
    to_encode.update({"exp": expire})
    return pyjwt.encode(to_encode, settings.secret_key, algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict | None:
    try:
        return pyjwt.decode(token, settings.secret_key, algorithms=[ALGORITHM], leeway=60)
    except pyjwt.PyJWTError as e:
        import sys
        print(f"JWT DECODE ERROR: {e}", file=sys.stderr, flush=True)
        return None