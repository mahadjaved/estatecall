import { NextResponse } from 'next/server'
import { getSiteUrl } from '@/lib/site-url'

export async function GET() {
  const siteUrl = getSiteUrl()
  const script = `
(function() {
  if (window.__AI_WIDGET_LOADED__) return;
  window.__AI_WIDGET_LOADED__ = true;

  var APP_URL = '${siteUrl}';
  var BUSINESS_ID = '${process.env.NEXT_PUBLIC_DEMO_BUSINESS_ID || ''}';

  var container = document.createElement('div');
  container.id = 'ai-agent-widget';
  container.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:999999;';

  var iframe = document.createElement('iframe');
  iframe.src = APP_URL + '/widget-demo' + (BUSINESS_ID ? '?business_id=' + BUSINESS_ID : '');
  iframe.style.cssText = 'width:380px;height:520px;border:none;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,0.15);';

  container.appendChild(iframe);
  document.body.appendChild(container);
})();
`;

  return new NextResponse(script, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
