import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET() {
  // When the custom website is disabled, return an empty no-op script.
  try {
    const supabase = await createClient()
    if (supabase) {
      const { data: site } = await supabase
        .from('websites')
        .select('is_published')
        .eq('is_primary', true)
        .limit(1)
        .maybeSingle()
      if (site && (site as { is_published?: boolean }).is_published === false) {
        return new NextResponse('/* widget disabled — custom website is off */', {
          headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      }
    }
  } catch {
    // Fail open — serve the widget if the check errors
  }

  const script = `
(function() {
  if (window.__AI_WIDGET_LOADED__) return;
  window.__AI_WIDGET_LOADED__ = true;

  var APP_URL = '${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}';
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
