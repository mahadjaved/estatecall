import asyncio
import hmac
import json
import os
import time
from contextlib import asynccontextmanager, suppress
from uuid import UUID
from fastapi import FastAPI, Depends, Header, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from aiortc import RTCIceServer
from pipecat.transports.smallwebrtc.connection import SmallWebRTCConnection
from loguru import logger
from .models import SessionConfig, Offer
from .outbox import Outbox
from .pipeline import Conversation
# Speech payloads and credentials must not appear in application logs.
logger.remove()

sessions: dict[str, Conversation] = {}
tombstones: dict[str, float] = {}
lock = asyncio.Lock()

def secret():
    value = os.environ.get('VOICE_SERVICE_SECRET', '')
    if len(value) < 32:
        raise RuntimeError('VOICE_SERVICE_SECRET must contain at least 32 characters')
    return value

def authorize(authorization: str = Header(default='')):
    if not hmac.compare_digest(authorization.encode(), f'Bearer {secret()}'.encode()):
        raise HTTPException(401, 'Unauthorized')

@asynccontextmanager
async def lifespan(app):
    key = secret()
    crm = os.environ['VOICE_CRM_URL']
    if not crm.startswith(('http://', 'https://')):
        raise RuntimeError('Invalid VOICE_CRM_URL')
    app.state.ice = json.loads(os.environ.get('VOICE_ICE_SERVERS', '[]'))
    app.state.outbox = Outbox(os.environ.get('VOICE_OUTBOX_PATH', '/data/voice-outbox.sqlite'), crm, key)
    sender = asyncio.create_task(app.state.outbox.run())
    try:
        yield
    finally:
        current = list(sessions.values())
        await asyncio.gather(*(s.stop('server_shutdown') for s in current), return_exceptions=True)
        jobs = [s.job for s in current if s.job]
        if jobs:
            await asyncio.gather(*jobs, return_exceptions=True)
        sender.cancel()
        with suppress(asyncio.CancelledError):
            await sender
        await app.state.outbox.flush()
        await app.state.outbox.close()

app = FastAPI(title='EstateCall Voice Runtime', lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

@app.exception_handler(RequestValidationError)
async def validation_error(_request, _error):
    return JSONResponse({'detail': 'Invalid voice request'}, status_code=422)

@app.get('/health', dependencies=[Depends(authorize)])
async def health():
    return {'ready': True, 'active_sessions': len(sessions)}

@app.post('/sessions', dependencies=[Depends(authorize)])
async def create_session(config: SessionConfig):
    from pipecat.transcriptions.language import Language
    try:
        Language(config.language)
    except ValueError:
        raise HTTPException(422, 'Unsupported language')
    sid = str(config.id)
    async with lock:
        for old, deadline in list(tombstones.items()):
            if deadline < time.monotonic():
                del tombstones[old]
        if sid in tombstones:
            raise HTTPException(410, 'Session ended')
        if sid in sessions:
            return {'ice_servers': app.state.ice}
        if len(sessions) >= int(os.environ.get('VOICE_MAX_SESSIONS', '20')):
            raise HTTPException(429, 'Runtime at capacity')
        connection = SmallWebRTCConnection(ice_servers=[RTCIceServer(**item) for item in app.state.ice], connection_timeout_secs=30)
        conversation = Conversation(config, connection, os.environ['VOICE_CRM_URL'], secret(), app.state.outbox)
        sessions[sid] = conversation
        app.state.outbox.active.add(sid)
        async def run():
            try:
                await conversation.run()
            finally:
                sessions.pop(sid, None)
                tombstones[sid] = time.monotonic() + 1000
        conversation.job = asyncio.create_task(run())
    return {'ice_servers': app.state.ice}

@app.post('/sessions/{session_id}/offer', dependencies=[Depends(authorize)])
async def offer(session_id: UUID, body: Offer):
    conversation = sessions.get(str(session_id))
    if not conversation or conversation.closing:
        raise HTTPException(410, 'Session ended')
    if getattr(conversation, 'offered', False):
        raise HTTPException(409, 'Offer already submitted')
    conversation.offered = True
    try:
        await asyncio.wait_for(conversation.connection.initialize(body.sdp, body.type), timeout=20)
        return conversation.connection.get_answer()
    except Exception:
        await conversation.stop('invalid_offer')
        raise HTTPException(400, 'Could not negotiate audio')

@app.delete('/sessions/{session_id}', dependencies=[Depends(authorize)])
async def end(session_id: UUID):
    sid = str(session_id)
    # DELETE may arrive before a timed-out POST finishes. The tombstone prevents resurrection.
    async with lock:
        tombstones[sid] = time.monotonic() + 1000
        conversation = sessions.get(sid)
    if conversation:
        await conversation.stop()
    return {'ended': True}
