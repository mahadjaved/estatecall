# Third-party notices

## React Bits Strands

Upstream: https://github.com/DavidHDev/react-bits
Revision: 14330e6963f6c5ddd773ee2af844d0630c22b958
License: MIT + Commons Clause License Condition v1.0 (full text below).

The React Bits `Strands` component was incorporated for the in-app assistant's orb. `src/components/assistant/strands/Strands.jsx` and `Strands.css` are unmodified copies of `src/content/Animations/Strands/Strands.jsx` and `Strands.css` at the revision above. `Strands.d.ts` beside them is EstateCall's own file and only describes the props.

The licence permits using the component as part of an application, including a commercial one. It does not permit selling, sublicensing or redistributing the component itself, alone, in a bundle or as a ported version. EstateCall ships it only as part of the dashboard.

### React Bits license text

```text
MIT + Commons Clause License Condition v1.0

Copyright (c) 2026 David Haz

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, and distribute the Software **as part of an application, website, or product**, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

## Commons Clause Restriction

You may use this Software, including for any commercial purpose, **so long as you do not sell, sublicense, or redistribute the components themselves-whether alone, in a bundle, or as a ported version.**

The same restriction covers the React Bits tools (Background Studio, Texture Lab, Shape Magic, Center Stage, Sound Lab and any tools added later) and the sounds in the sound library. **You may not sell, sublicense, or redistribute the tools or the sounds themselves, or offer the tools or a substantially similar copy of them as a hosted service-whether alone, in a bundle, or as a ported version.**

What you make with the tools is yours to use. You can use exported code, images, videos, and audio files in any personal or commercial application, website, or product, including paid ones. **You may not sell or redistribute the exports on their own, either individually or as the product itself, such as a sound, texture, background, or template pack.**

## No Warranty

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Dograh voice runtime code

Upstream: https://github.com/dograh-hq/dograh
Revision: 63908dd6394a92aa2d3270703cf547ee4567ba40
License: BSD-2-Clause (full text below).

The native browser voice implementation adapts the upstream WebRTC / Pipecat pipeline composition and audio configuration. `services/voice/estatecall_voice/audio_config.py` is adapted from `api/services/pipecat/audio_config.py`. The voice picker adapts the search, pending selection and playback lifecycle of `ui/src/components/VoiceSelectorModal.tsx` to EstateCall's own routes and shadcn components.

EstateCall owns session authorization, tenant limits, shared knowledge retrieval, provider credentials, transcripts, signaling routes and website interface. No upstream hosted service, API key, widget script, account, telemetry or runtime package is required. Upstream names appear only in these required source attributions and historical migration filenames.

Pipecat and its dependencies retain their respective licenses in the runtime image. This port uses the open source audio stack directly; it does not reproduce upstream telephony campaigns, billing, organization management or its full visual workflow editor.

### Dograh license text

```text
BSD 2-Clause License

Copyright (c) 2025, Zansat Technologies Private Limited

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## wacrm

The [AI Agent suite](docs/ai-agent.md) and [WhatsApp inbox](docs/whatsapp-setup.md#7-crm-features-in-the-inbox) incorporate code adapted from [wacrm](https://github.com/ArnasDon/wacrm), licensed under MIT.

### wacrm license text

```text
MIT License

Copyright (c) 2026 Arnas Donauskas

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
