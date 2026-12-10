const accessStyle = `<style>
#site-access-dialog { color: #f7f4ed; background: #14151e; border: 1px solid #ffd85c; padding: 1.5rem; max-width: min(28rem, 85vw); }
#site-access-dialog::backdrop { background: #07080bd9; }
#site-access-dialog h1, #site-access-dialog h2 { margin: 0 0 .75rem; }
#site-access-dialog p { line-height: 1.5; }
#site-access-link, #site-access-open { display: inline-block; background: #ffd85c; color: #15140e; padding: .75rem 1rem; font-weight: 700; border: 0; }
#site-access-open { position: fixed; right: 1rem; bottom: max(1rem, env(safe-area-inset-bottom)); z-index: 1000; }
#site-access-dialog button { margin: .5rem; }
</style>`;

export function signInPrompt(homepage) {
  return `${accessStyle}
${homepage ? '<button id="site-access-open" type="button">Log in for full access</button>' : ''}
<dialog id="site-access-dialog" ${homepage ? '' : 'open'} aria-labelledby="site-access-title">
  <${homepage ? 'h2' : 'h1'} id="site-access-title">Log in for full access</${homepage ? 'h2' : 'h1'}>
  <p>Use any Telegram account to open the site. Group membership is optional.</p>
  <p>We use your Telegram ID, profile name and username (if set) to recognise your account, and keep session records to keep you signed in. Sign-in does not ask for your Telegram password, phone number or private messages.</p>
  <p id="site-access-status" role="status"></p>
  <a id="site-access-link" href="https://api.cryptomoonboys.com/telegram/website/start?return_to=https%3A%2F%2Fcryptomoonboys.com%2F">Log in with Telegram</a>
  ${homepage ? '<form method="dialog"><button type="submit">Keep browsing homepage</button></form>' : '<p><a href="/" style="color: #ffd85c">Back to the homepage</a></p>'}
</dialog>
<script data-cfasync="false" src="/_site-access/prompt.js" defer></script>`;
}

export const signInScript = `
(() => {
  const homeButton = document.getElementById('site-access-open');
  const dialog = document.getElementById('site-access-dialog');
  const link = document.getElementById('site-access-link');
  const status = document.getElementById('site-access-status');
  const login = new URL(link.href);
  const destination = new URL(location.href);
  destination.hash = '';
  login.searchParams.set('return_to', destination.href);
  link.href = login.href;
  if (homeButton) {
    homeButton.addEventListener('click', () => {
      if (!dialog.open) dialog.showModal();
    });
    dialog.showModal();
  }
  async function finishSignIn() {
    try {
      const initData = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
      const action = initData ? 'mini-app-session' : 'session';
      const response = await fetch('https://api.cryptomoonboys.com/telegram/website/' + action, {
        credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(8000),
        ...(initData ? { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ init_data: initData }) } : {}),
      });
      if (response.status === 401 || response.status === 403) return;
      if (!response.ok) throw new Error();
      const { telegram_auth: auth } = await response.json();
      if (!auth) return;
      const grant = await fetch('/_site-access/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proof: auth.hash }), signal: AbortSignal.timeout(8000)
      });
      if (grant.status === 204) location.reload();
      else if (grant.status !== 401) throw new Error();
    } catch {
      status.textContent = 'We could not check your session. Try signing in again.';
    }
  }
  finishSignIn();
})();
`;
