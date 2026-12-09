import { ArcadeSync } from '/js/arcade-sync.js';

const game = 'tag-digger';
const frame = document.querySelector('#tag-digger');
const source = new URL(frame.src).origin;
const post = document.querySelector('#post-score');
const status = document.querySelector('#score-status');
const board = document.querySelector('#scores');
const boardStatus = document.querySelector('#board-status');
let score = null;
let posting = false;

function endpoint(mode) {
  const config = window.MOONBOYS_API;
  const info = config?.getLeaderboardApiInfo?.({ mode });
  const url = info?.url || config?.LEADERBOARD_URL;
  if (!url) throw new Error('Leaderboard endpoint unavailable');
  return new URL(url, location.origin);
}

async function refreshBoard() {
  try {
    const url = endpoint('read');
    url.searchParams.set('game', game);
    url.searchParams.set('mode', 'raw');
    const response = await fetch(url);
    if (!response.ok) throw new Error('Leaderboard request failed');
    const entries = await response.json();
    if (!Array.isArray(entries)) throw new Error('Unexpected leaderboard response');
    board.replaceChildren(...entries.slice(0, 20).map(entry => {
      const item = document.createElement('li');
      item.textContent = entry.player + ' · ' + Number(entry.score).toLocaleString();
      return item;
    }));
    boardStatus.textContent = entries.length ? '' : 'No posted scores yet.';
  } catch {
    boardStatus.textContent = 'Leaderboard unavailable. Refresh to try again.';
  }
}

window.addEventListener('message', event => {
  if (event.origin !== source || event.source !== frame.contentWindow) return;
  if (event.data?.type !== 'tag-digger:finished') return;
  const result = event.data.score;
  if (!Number.isSafeInteger(result) || result <= 0 || result > 1_000_000_000) return;
  score = result;
  post.disabled = posting;
  status.textContent = 'Last run: ' + score.toLocaleString() + ' points.';
});

post.addEventListener('click', async () => {
  if (posting || score === null) return;
  const submitted = score;
  posting = true;
  post.disabled = true;
  try {
    const auth = await ArcadeSync.getTelegramAuth();
    if (!auth?.hash || !auth?.auth_date) {
      status.textContent = 'Log in with Telegram, then finish a run to post.';
      return;
    }
    const response = await fetch(endpoint('write'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game, score: submitted, telegram_auth: auth })
    });
    if (response.status === 401 || response.status === 403) {
      status.textContent = 'Score rejected. Check your Telegram sign-in.';
      return;
    }
    if (!response.ok || !(await response.json()).accepted) throw new Error('Score rejected');
    if (score === submitted) score = null;
    status.textContent = 'Score posted. Your best run counts.';
    await refreshBoard();
  } catch {
    status.textContent = 'Score could not be posted. Try again.';
  } finally {
    posting = false;
    post.disabled = score === null;
  }
});

void refreshBoard();
