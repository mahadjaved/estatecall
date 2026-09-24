"""Exercise the real WebRTC transport and pipeline, with only cloud TTS replaced."""
import asyncio
import json
from uuid import uuid4
import numpy as np
import pytest
from aiortc import RTCPeerConnection, RTCConfiguration, RTCSessionDescription, AudioStreamTrack
from pipecat.frames.frames import TTSAudioRawFrame
from pipecat.services.openai.tts import OpenAITTSService
from pipecat.transports.smallwebrtc.connection import SmallWebRTCConnection
from estatecall_voice.models import SessionConfig
from estatecall_voice.pipeline import Conversation

class Events:
    def __init__(self):
        self.active=set();self.sent=[];self.saved=[]
    async def send(self,sid,payload):self.sent.append(payload)
    def put(self,sid,payload):self.saved.append(payload)

@pytest.mark.asyncio
async def test_real_webrtc_audio_transcript_and_cleanup(monkeypatch):
    # Constrain this integration test to loopback; it does not enumerate host interfaces.
    import aioice.ice
    monkeypatch.setattr(aioice.ice, 'get_host_addresses', lambda **kwargs: ['127.0.0.1'])
    async def synthesize(self,text,context_id):
        samples=(np.sin(np.arange(24000)*2*np.pi*440/24000)*12000).astype(np.int16)
        for offset in range(0,len(samples),480):
            yield TTSAudioRawFrame(samples[offset:offset+480].tobytes(),24000,1,context_id=context_id)
    monkeypatch.setattr(OpenAITTSService,'run_tts',synthesize)
    config=SessionConfig(id=uuid4(),greeting='Hello from your concierge.',language='en',stt={'provider':'openai','model':'whisper-1','api_key':'test'},tts={'provider':'openai','model':'gpt-4o-mini-tts','voice':'alloy','api_key':'test'})
    connection=SmallWebRTCConnection(ice_servers=[])
    events=Events();conversation=Conversation(config,connection,'http://crm.invalid','test-secret',events)
    pc=RTCPeerConnection(RTCConfiguration(iceServers=[]))
    pc.addTrack(AudioStreamTrack())
    channel=pc.createDataChannel('estatecall')
    messages=[];audible=asyncio.Event();received=[]
    @channel.on('message')
    def message(raw):
        messages.append(json.loads(raw))
    @pc.on('track')
    def track(track):
        async def consume():
            while True:
                frame=await track.recv()
                if np.max(np.abs(frame.to_ndarray()))>100:
                    audible.set()
        received.append(asyncio.create_task(consume()))
    job=asyncio.create_task(conversation.run())
    try:
        await pc.setLocalDescription(await pc.createOffer())
        await connection.initialize(pc.localDescription.sdp,'offer')
        answer=connection.get_answer()
        await pc.setRemoteDescription(RTCSessionDescription(sdp=answer['sdp'],type='answer'))
        await asyncio.wait_for(audible.wait(),15)
        assert {'status':'connected'} in events.sent
        for _ in range(50):
            if any(m.get('type')=='transcript' for m in messages):break
            await asyncio.sleep(.1)
        assert any(m.get('content')==config.greeting for m in messages), messages
        assert not conversation.failed
        await conversation.stop('customer_ended')
        await asyncio.wait_for(job,10)
        assert events.saved[-1]['end_reason']=='customer_ended'
        assert events.saved[-1]['status']=='completed'
        assert connection.is_connected() is False
    finally:
        await pc.close()
        for task in received:task.cancel()
        if not job.done():
            await conversation.stop('test_cleanup')
            try:await asyncio.wait_for(job,5)
            except asyncio.TimeoutError:job.cancel()
