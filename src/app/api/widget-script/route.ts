import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  // Resolve the app origin at request time so the embedded iframe always
  // points at the host this script was served from — never the visitor's own
  // localhost. NEXT_PUBLIC_APP_URL is still honoured when explicitly set.
  let appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/$/, '')
  if (!appUrl) {
    appUrl = new URL(request.url).origin
  }

  const businessId = process.env.NEXT_PUBLIC_DEMO_BUSINESS_ID || ''

  const script = `
(function() {
  if (window.__AI_WIDGET_LOADED__) return;
  window.__AI_WIDGET_LOADED__ = true;

  var APP_URL = '${appUrl}';
  var BUSINESS_ID = '${businessId}';

  function mount() {
    if (document.getElementById('ai-agent-widget')) return;

    var container = document.createElement('div');
    container.id = 'ai-agent-widget';
    container.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:999999;';

    var iframe = document.createElement('iframe');
    iframe.allow = 'microphone';
    iframe.src = APP_URL + '/widget-demo' + (BUSINESS_ID ? '?business_id=' + BUSINESS_ID : '');
    iframe.style.cssText = 'width:min(380px,calc(100vw - 40px));height:min(520px,calc(100dvh - 40px));border:none;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,0.15);';

    container.appendChild(iframe);
    document.body.appendChild(container);
  }

  // The script may be injected before <body> exists (e.g. from <head>), in
  // which case appending immediately would throw "Cannot read properties of
  // null (reading 'appendChild')".
  if (document.body) {
    mount();
  } else {
    document.addEventListener('DOMContentLoaded', mount);
  }
})();
`

  return new NextResponse(script, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}

