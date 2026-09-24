from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, SecretStr

class StrictModel(BaseModel):
    model_config = ConfigDict(extra='forbid')

class Recognition(StrictModel):
    provider: Literal['openai', 'deepgram']
    model: str = Field(min_length=1, max_length=100)
    api_key: SecretStr

class Synthesis(StrictModel):
    provider: Literal['openai', 'elevenlabs', 'cartesia']
    model: str = Field(min_length=1, max_length=100)
    api_key: SecretStr
    voice: str = Field(min_length=1, max_length=200)
    speed: float = Field(default=1, ge=.8, le=1.2)

class SessionConfig(StrictModel):
    id: UUID
    greeting: str = Field(max_length=600)
    language: str = Field(pattern=r'^[a-z]{2,3}(-[A-Z]{2})?$')
    stt: Recognition
    tts: Synthesis
    interruptible: bool = True
    silence_timeout: int = Field(default=30, ge=10, le=120)
    max_duration: int = Field(default=300, ge=30, le=900)

class Offer(StrictModel):
    type: Literal['offer']
    sdp: str = Field(min_length=1, max_length=64000)
