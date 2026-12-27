from datetime import datetime
from zoneinfo import ZoneInfo
from pydantic_settings import BaseSettings, SettingsConfigDict

MYT = ZoneInfo("Asia/Kuala_Lumpur")


def now_myt() -> datetime:
    return datetime.now(MYT)


class Settings(BaseSettings):
    APP_NAME: str = "WattsOn"
    APP_ENV: str = "development"
    DOMAIN: str = "https://wattson.example.com"
    ALLOWED_ORIGINS: str = "http://localhost:8871,http://127.0.0.1:8871"

    DATABASE_URL: str = "postgresql://wattson_user:CHANGE_ME@wattson_db:5432/wattson_db"

    SECRET_KEY: str = "change_me_to_a_secure_64_char_random_hex_string"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_HOURS: int = 24
    COOKIE_NAME: str = "wattson_session"
    COOKIE_SECURE: bool = False  # True in production HTTPS

    MQTT_BROKER_HOST: str = "wattson_mqtt"
    MQTT_BROKER_PORT: int = 1883
    MQTT_TOPIC_PREFIX: str = "wattson"

    RESEND_API_KEY: str = ""
    RESEND_FROM_EMAIL: str = "WattsOn <wattson@mail.example.com>"
    SUPER_ADMIN_EMAIL: str = "admin@example.com"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def ENV(self) -> str:
        return self.APP_ENV

    @property
    def JWT_ALGORITHM(self) -> str:
        return self.ALGORITHM

    @property
    def ACCESS_TOKEN_EXPIRE_MINUTES(self) -> int:
        return self.ACCESS_TOKEN_EXPIRE_HOURS * 60

    @property
    def MQTT_HOST(self) -> str:
        return self.MQTT_BROKER_HOST

    @property
    def MQTT_PORT(self) -> int:
        return self.MQTT_BROKER_PORT

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]


settings = Settings()
