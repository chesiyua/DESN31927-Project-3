// Repeat a check every `ms` milliseconds, but only while the page is on screen.
// A hidden tab makes no requests (fewer Netlify function calls); coming back checks at once.
// Returns a function that stops it.
export function every(ms, fn) {
  const timer = setInterval(() => { if (!document.hidden) fn(); }, ms);
  const back = () => { if (!document.hidden) fn(); };
  document.addEventListener('visibilitychange', back);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', back);
  };
}
