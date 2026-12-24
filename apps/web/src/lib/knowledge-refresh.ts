const REFRESH_INTERVAL_MS = 60_000;

export function watchKnowledgeRefresh(onRefresh: () => void): () => void {
  const refreshWhenVisible = () => {
    if (document.visibilityState === 'visible') onRefresh();
  };
  const timer = window.setInterval(refreshWhenVisible, REFRESH_INTERVAL_MS);
  document.addEventListener('visibilitychange', refreshWhenVisible);
  window.addEventListener('focus', refreshWhenVisible);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', refreshWhenVisible);
    window.removeEventListener('focus', refreshWhenVisible);
  };
}
