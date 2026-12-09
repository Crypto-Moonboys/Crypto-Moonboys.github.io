import { ArcadeSync } from '/js/arcade-sync.js';

const waxp = 'https://waxpblockchain.com';
const leaderboard = waxp + '/games/tag-digger/leaderboard.html';
const game = 'tag-digger';
const query = new URLSearchParams(location.search);

function endpoint(mode) {
  const config = window.MOONBOYS_API;
  const url = config?.getLeaderboardApiInfo
    ? config.getLeaderboardApiInfo({ mode })?.url
    : config?.LEADERBOARD_URL;
  if (!url) throw new Error('Leaderboard endpoint unavailable');
  return new URL(url, location.origin);
}

async function sendPublicBoard() {
  let entries = null;
  try {
    const url = endpoint('read');
    url.searchParams.set('game', game);
    url.searchParams.set('mode', 'raw');
    const response = await fetch(url);
    if (!response.ok) throw new Error('Leaderboard unavailable');
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('Invalid leaderboard response');
    entries = rows.filter(row => typeof row?.player === 'string' && Number.isSafeInteger(row.score))
      .slice(0, 20).map(({ player, score }) => ({ player, score }));
  } catch {
    // Null tells WAXP to show a retry message.
  }
  window.parent.postMessage({ type: 'tag-digger:board', entries }, waxp);
}

async function connect() {
  const status = document.getElementById('status');
  const login = document.getElementById('login-options');
  const post = document.getElementById('post-score');
  const score = Number(query.get('score'));
  const hasScore = Number.isSafeInteger(score) && score > 0 && score <= 1_000_000_000;

  try {
    const auth = await ArcadeSync.getTelegramAuth();
    if (!auth?.hash || !auth?.auth_date) {
      status.textContent = 'Log in with Telegram to post a Tag Digger score.';
      login.hidden = false;
      return;
    }
  } catch {
    status.textContent = 'Telegram sign-in could not be checked. Try logging in again.';
    login.hidden = false;
    return;
  }

  status.textContent = hasScore
    ? 'Post ' + score.toLocaleString() + ' points to the WAXP leaderboard?'
    : 'Telegram is connected. Return to your WAXP tab to play or post a score.';
  if (!hasScore) return;
  post.hidden = false;
  post.addEventListener('click', async () => {
    post.disabled = true;
    try {
      const auth = await ArcadeSync.getTelegramAuth();
      if (!auth?.hash || !auth?.auth_date) {
        status.textContent = 'Your Telegram session expired. Log in again.';
        login.hidden = false;
        return;
      }
      const response = await fetch(endpoint('write'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game, score, telegram_auth: auth })
      });
      if ([401, 403].includes(response.status)) {
        status.textContent = 'The leaderboard could not verify this submission. Check your Telegram account.';
        login.hidden = false;
        return;
      }
      if (!response.ok || !(await response.json()).accepted) throw new Error('Score rejected');
      status.textContent = 'Score posted. Return to your WAXP tab to see the leaderboard.';
      post.hidden = true;
    } catch {
      status.textContent = 'Score could not be posted. Try again.';
    } finally {
      post.disabled = false;
    }
  });
}

if (window.parent !== window) {
  if (query.has('board')) void sendPublicBoard();
} else if (query.has('connect') || query.has('score')) {
  void connect();
} else {
  location.replace(leaderboard);
}
