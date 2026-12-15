// Coin Rush Dev: the page checks version.json whenever it opens or comes back to the front and
// reloads when a newer push has been published, so the home-screen app is always the latest.
declare const __BUILD__: { id: string; commit: string; branch: string; time: string };

export const build = __BUILD__;

let checking = false;
async function check(): Promise<void> {
  if (checking || location.protocol === 'file:') return;
  checking = true;
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const latest = (await res.json()) as { id: string };
      if (latest.id && latest.id !== build.id && sessionStorage.getItem('coinrush.reloadedFor') !== latest.id) {
        // A fresh URL so a cached copy of the old page can't come back (at most once per build).
        sessionStorage.setItem('coinrush.reloadedFor', latest.id);
        const url = new URL(location.href);
        url.searchParams.set('v', latest.id);
        location.replace(url.toString());
      }
    }
  } catch {
    /* Offline or no version file (single-page build): keep playing. */
  } finally {
    checking = false;
  }
}

export function watchForUpdates(canReload: () => boolean): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && canReload()) void check();
  });
  window.addEventListener('pageshow', () => canReload() && void check());
}

/** "DEV · main · abc1234 · Dec 15, 04:50" in the viewer's time. */
export function buildLabel(): string {
  const d = new Date(build.time);
  const when = d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `DEV · ${build.branch} · ${build.commit} · ${when}`;
}
