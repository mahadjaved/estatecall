export function DockModeBootScript() {
  const code = `
    try {
      var dock = localStorage.getItem('estatecall_dock_mode');
      if (dock === 'true') {
        document.documentElement.setAttribute('data-dock', 'true');
      }
    } catch (e) {}
  `
  return <script dangerouslySetInnerHTML={{ __html: code }} />
}
