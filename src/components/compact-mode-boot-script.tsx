export function CompactModeBootScript() {
  const code = `
    try {
      var compact = localStorage.getItem('estatecall_compact_mode');
      if (compact === 'true') {
        document.documentElement.setAttribute('data-compact', 'true');
      }
    } catch (e) {}
  `
  return <script dangerouslySetInnerHTML={{ __html: code }} />
}
