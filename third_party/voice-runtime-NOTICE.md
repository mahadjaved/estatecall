# Voice runtime source attribution

Upstream: https://github.com/dograh-hq/dograh
Revision: 63908dd6394a92aa2d3270703cf547ee4567ba40
License: BSD-2-Clause (retained in voice-runtime-LICENSE).

The native browser voice implementation adapts the upstream WebRTC / Pipecat pipeline composition and audio configuration. `services/voice/estatecall_voice/audio_config.py` is adapted from `api/services/pipecat/audio_config.py`. The voice picker adapts the search, pending selection and playback lifecycle of `ui/src/components/VoiceSelectorModal.tsx` to EstateCall's own routes and shadcn components.

EstateCall owns session authorization, tenant limits, shared knowledge retrieval, provider credentials, transcripts, signaling routes and website interface. No upstream hosted service, API key, widget script, account, telemetry or runtime package is required. Upstream names appear only in these required source attributions and historical migration filenames.

Pipecat and its dependencies retain their respective licenses in the runtime image. This port uses the open source audio stack directly; it does not reproduce upstream telephony campaigns, billing, organization management or its full visual workflow editor.
