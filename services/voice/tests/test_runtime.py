import asyncio
import json
from uuid import uuid4
import httpx
import pytest
from fastapi.testclient import TestClient
from estatecall_voice.app import app, sessions, tombstones
from estatecall_voice.models import SessionConfig
from estatecall_voice.outbox import Outbox
from estatecall_voice.pipeline import speech_services

SECRET = 'test-secret-' * 4

def config():
    return dict(id=str(uuid4()), greeting='Hello', language='en', stt=dict(provider='openai',model='whisper-1',api_key='private-stt'), tts=dict(provider='openai',model='gpt-4o-mini-tts',voice='alloy',api_key='private-tts'))

@pytest.fixture
def client(monkeypatch,tmp_path):
    monkeypatch.setenv('VOICE_SERVICE_SECRET',SECRET)
    monkeypatch.setenv('VOICE_CRM_URL','http://crm.invalid')
    monkeypatch.setenv('VOICE_OUTBOX_PATH',str(tmp_path/'events.sqlite'))
    sessions.clear();tombstones.clear()
    with TestClient(app) as client:
        yield client

def test_auth_and_secret_redaction(client):
    assert client.get('/health').status_code == 401
    assert client.post('/sessions',json=config()).status_code == 401
    headers={'Authorization':f'Bearer {SECRET}'}
    assert client.get('/health',headers=headers).json()['ready']
    body=config();body['stt']['model']=None
    response=client.post('/sessions',headers=headers,json=body)
    assert response.status_code==422
    assert 'private-stt' not in response.text

def test_deleted_session_cannot_restart(client):
    body=config();headers={'Authorization':f'Bearer {SECRET}'}
    assert client.delete(f'/sessions/{body["id"]}',headers=headers).status_code==200
    assert client.post('/sessions',headers=headers,json=body).status_code==410

def test_all_speech_provider_combinations_construct():
    for stt in ['openai','deepgram']:
        for tts in ['openai','elevenlabs','cartesia']:
            body=config();body['stt']['provider']=stt;body['tts']['provider']=tts
            a,b=speech_services(SessionConfig(**body))
            assert a is not None and b is not None

@pytest.mark.asyncio
async def test_outbox_retries_and_recovers(tmp_path):
    outbox=Outbox(str(tmp_path/'events.sqlite'),'http://crm.invalid',SECRET)
    attempts=[]
    async def handler(request):
        attempts.append(request)
        return httpx.Response(503 if len(attempts)==1 else 200)
    await outbox.client.aclose()
    outbox.client=httpx.AsyncClient(transport=httpx.MockTransport(handler),base_url='http://crm.invalid',headers={'Authorization':f'Bearer {SECRET}'})
    payload={'status':'completed','transcript':[{'role':'user','content':'Find a home'}]}
    outbox.put('session',payload)
    outbox.active.add('session');await outbox.flush();assert not attempts
    outbox.active.clear();await outbox.flush()
    assert outbox.db.execute('SELECT count(*) FROM events').fetchone()[0]==1
    await outbox.flush()
    assert outbox.db.execute('SELECT count(*) FROM events').fetchone()[0]==0
    assert json.loads(attempts[1].content)==payload
    assert attempts[1].headers['authorization']==f'Bearer {SECRET}'
    outbox.put('recover',payload);await outbox.close()
    recovered=Outbox(str(tmp_path/'events.sqlite'),'http://crm.invalid',SECRET)
    assert recovered.db.execute('SELECT id FROM events').fetchone()[0]=='recover'
    await recovered.close()
