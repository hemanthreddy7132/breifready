// Applies the system colour scheme before the first paint, on every page (no light flash in dark
// mode). A separate file because the Content-Security-Policy does not allow inline scripts.
try {
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    document.documentElement.classList.add('dark');
  }
} catch {
  // keep the light theme
}
