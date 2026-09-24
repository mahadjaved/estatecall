"""Native WebRTC speech pipeline. See third_party/voice-runtime-NOTICE.md."""
import asyncio
import time
import httpx
from datetime import datetime, timezone
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.frames.frames import TTSSpeakFrame, EndFrame, FunctionCallResultProperties
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineWorker, PipelineParams
from pipecat.workers.runner import WorkerRunner
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair, LLMUserAggregatorParams
from pipecat.services.openai.llm import OpenAILLMService
from pipecat.services.openai.stt import OpenAISTTService
from pipecat.services.openai.tts import OpenAITTSService
from pipecat.services.deepgram.stt import DeepgramSTTService
from pipecat.services.elevenlabs.tts import ElevenLabsTTSService
from pipecat.services.cartesia.tts import CartesiaTTSService, GenerationConfig
from pipecat.services.llm_service import FunctionCallParams
from pipecat.adapters.schemas.function_schema import FunctionSchema
from pipecat.transcriptions.language import Language
from pipecat.transports.base_transport import TransportParams
from pipecat.transports.smallwebrtc.transport import SmallWebRTCTransport
from pipecat.turns.user_mute.always_user_mute_strategy import AlwaysUserMuteStrategy
from .audio_config import AudioConfig


def speech_services(config):
    language = Language(config.language)
    stt_class = OpenAISTTService if config.stt.provider == 'openai' else DeepgramSTTService
    stt = stt_class(api_key=config.stt.api_key.get_secret_value(), settings=stt_class.Settings(model=config.stt.model, language=language))
    tts_class = {'openai': OpenAITTSService, 'elevenlabs': ElevenLabsTTSService, 'cartesia': CartesiaTTSService}[config.tts.provider]
    settings = dict(model=config.tts.model, voice=config.tts.voice, language=language)
    if config.tts.provider == 'cartesia':
        settings['generation_config'] = GenerationConfig(speed=config.tts.speed)
    else:
        settings['speed'] = config.tts.speed
    tts = tts_class(api_key=config.tts.api_key.get_secret_value(), settings=tts_class.Settings(**settings))
    return stt, tts


class Conversation:
    def __init__(self, config, connection, crm_url, secret, outbox):
        self.config, self.connection, self.outbox = config, connection, outbox
        self.started = time.monotonic()
        self.connected_at = None
        self.transcript = []
        self.reason = 'completed'
        self.failed = False
        self.closing = False
        self.worker = None
        self.job = None
        self.deadline = None
        self.crm_url, self.secret = crm_url, secret

    def emit(self, event):
        self.connection.send_app_message(event)

    async def stop(self, reason='customer_ended'):
        if self.closing:
            return
        self.closing = True
        self.reason = reason
        if self.worker:
            await self.worker.cancel()
        else:
            await self.connection.disconnect()

    async def run(self):
        try:
            if self.closing:
                return
            stt, tts = speech_services(self.config)
            audio = AudioConfig(16000, 24000)
            transport = SmallWebRTCTransport(self.connection, TransportParams(audio_in_enabled=True, audio_out_enabled=True, audio_in_sample_rate=audio.transport_in_sample_rate, audio_out_sample_rate=audio.transport_out_sample_rate))
            llm = OpenAILLMService(api_key=self.secret, base_url=f'{self.crm_url.rstrip("/")}/api/voice/runtime/{self.config.id}', settings=OpenAILLMService.Settings(model='estatecall-shared'))
            context = LLMContext(messages=[], tools=[FunctionSchema(name='end_conversation', description='End when the visitor says goodbye or asks to end. Say a short goodbye before using this tool.', properties={}, required=[]),
                FunctionSchema(name='save_contact', description='Save contact details the visitor has provided and agreed to share for follow-up. Ask for their name and at least one email or phone. Include their preferences or request for a human in notes.', properties={'name': {'type': 'string'}, 'email': {'type': 'string'}, 'phone': {'type': 'string', 'description': 'International phone number with country code.'}, 'notes': {'type': 'string'}}, required=['name']),
                FunctionSchema(name='request_viewing', description='Request a viewing after saving contact details. First read back the date, time and time zone and obtain an explicit yes. This saves a request, not confirmed availability. Only one viewing per call.', properties={'confirmed': {'type': 'boolean'}, 'scheduled_at': {'type': 'string', 'description': 'ISO 8601 timestamp including time-zone offset.'}, 'notes': {'type': 'string'}}, required=['confirmed', 'scheduled_at']),
            ])
            aggregators = LLMContextAggregatorPair(context, user_params=LLMUserAggregatorParams(vad_analyzer=SileroVADAnalyzer(sample_rate=audio.vad_sample_rate), user_idle_timeout=self.config.silence_timeout, user_mute_strategies=[] if self.config.interruptible else [AlwaysUserMuteStrategy()]))
            self.worker = PipelineWorker(Pipeline([transport.input(), stt, aggregators.user(), llm, tts, transport.output(), aggregators.assistant()]), params=PipelineParams(audio_in_sample_rate=16000, audio_out_sample_rate=24000), idle_timeout_secs=45, cancel_runner_on_idle_timeout=False)

            async def end_conversation(params: FunctionCallParams):
                self.reason = 'goodbye'
                await params.result_callback({'ended': True}, properties=FunctionCallResultProperties(run_llm=False))
                await self.worker.queue_frame(EndFrame())
            llm.register_function('end_conversation', end_conversation)

            async def crm_action(params: FunctionCallParams):
                try:
                    async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
                        result = await client.post(f'{self.crm_url.rstrip("/")}/api/voice/runtime/{self.config.id}/tools', headers={'Authorization': f'Bearer {self.secret}'}, json={'name': params.function_name, 'arguments': dict(params.arguments)})
                        payload = result.json()
                        if not result.is_success and not isinstance(payload, dict):
                            payload = {'error': 'The CRM did not save this request. Do not claim success.'}
                except Exception:
                    payload = {'error': 'The CRM could not save this request. Do not claim success; offer text chat.'}
                await params.result_callback(payload)
            llm.register_function('save_contact', crm_action)
            llm.register_function('request_viewing', crm_action)

            @transport.event_handler('on_client_connected')
            async def connected(_transport, _client):
                if self.connected_at is not None:
                    return
                self.connected_at = time.monotonic()
                try:
                    await self.outbox.send(str(self.config.id), {'status': 'connected'})
                except Exception:
                    self.failed = True
                    asyncio.create_task(self.stop('crm_unavailable'))
                    return
                self.emit({'type': 'connected'})
                await self.worker.queue_frame(TTSSpeakFrame(self.config.greeting))

            @transport.event_handler('on_client_disconnected')
            async def disconnected(_transport, _client):
                asyncio.create_task(self.stop('disconnected'))

            def record(role, content):
                if not content:
                    return
                item = {'role': role, 'content': content[:2000], 'timestamp': datetime.now(timezone.utc).isoformat()}
                self.transcript = (self.transcript + [item])[-100:]
                self.emit({'type': 'transcript', **item})
                # Crash recovery: keep a current transcript snapshot, but deliver only final events.
                self.outbox.put(str(self.config.id), self.final_payload('runtime_interrupted', True))

            @aggregators.user().event_handler('on_user_turn_message_added')
            async def user_message(_aggregator, message):
                record('user', message.content)

            @aggregators.assistant().event_handler('on_assistant_turn_stopped')
            async def assistant_message(_aggregator, message):
                record('assistant', message.content)

            @aggregators.user().event_handler('on_user_turn_idle')
            async def idle(_aggregator):
                self.reason = 'silence_timeout'
                await self.worker.queue_frames([TTSSpeakFrame('I will end our conversation for now. You can call again whenever you are ready.'), EndFrame()])

            @self.worker.event_handler('on_pipeline_error')
            async def error(_worker, _frame):
                self.failed = True
                self.emit({'type': 'error', 'message': 'The voice service could not continue. Please try text chat.'})
                asyncio.create_task(self.stop('provider_error'))

            async def watchdog():
                while not self.closing:
                    await asyncio.sleep(1)
                    if self.connected_at is None and time.monotonic() - self.started > 35:
                        await self.stop('connection_timeout')
                    elif self.connected_at is not None and time.monotonic() - self.connected_at > self.config.max_duration:
                        await self.stop('duration_limit')
            self.deadline = asyncio.create_task(watchdog())
            runner = WorkerRunner(handle_sigint=False)
            await runner.add_workers(self.worker)
            await runner.run()
        except Exception:
            self.failed = True
            self.reason = 'runtime_error'
            self.emit({'type': 'error', 'message': 'Voice connection failed. Please try text chat.'})
        finally:
            self.closing = True
            if self.deadline:
                self.deadline.cancel()
            try:
                self.outbox.put(str(self.config.id), self.final_payload(self.reason, self.failed))
                self.outbox.active.discard(str(self.config.id))
                self.emit({'type': 'ended', 'reason': self.reason})
            finally:
                await self.connection.disconnect()

    def final_payload(self, reason, failed):
        duration = int(time.monotonic() - self.connected_at) if self.connected_at else 0
        return {'status': 'failed' if failed else 'completed', 'transcript': self.transcript, 'duration_seconds': min(duration, 1000), 'end_reason': reason}
