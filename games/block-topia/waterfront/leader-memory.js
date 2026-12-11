export function mountLeaderMemory(dialog, request, onClear) {
  const panel = dialog.querySelector('[data-memory]');
  const indicator = dialog.querySelector('[data-memory-indicator]');
  const status = panel.querySelector('[data-memory-status]');
  const save = panel.querySelector('[data-memory-save]');
  const speaker = panel.querySelector('[data-memory-speaker]');
  const history = panel.querySelector('[data-memory-history]');
  const turns = history.querySelector('ol');
  const older = panel.querySelector('[data-memory-older]');
  const clear = panel.querySelector('[data-memory-clear]');
  const confirm = panel.querySelector('[data-memory-confirm]');
  let npc;
  let owner;
  let enabled;
  let generation = 0;
  let cursor;

  const verifiedOwner = () => window.MOONBOYS_IDENTITY?.getTelegramId?.();
  const active = (ticket, identity) => generation === ticket && identity && verifiedOwner() === identity;
  const showSetting = () => {
    save.disabled = enabled === undefined;
    save.checked = enabled === true;
    status.textContent = enabled ? 'Saving is on for your account.' : 'Saving is off for your account.';
    indicator.textContent = enabled ? 'Saving new exchanges to your private history.' : '';
    indicator.hidden = enabled !== true;
  };
  const clearView = () => {
    turns.replaceChildren();
    history.hidden = older.hidden = confirm.hidden = true;
    cursor = null;
  };

  async function loadSettings() {
    const ticket = generation;
    const identity = owner;
    const result = await request({ memory_op: 'settings' });
    if (!active(ticket, identity)) return;
    if (!result.ok) {
      status.textContent = 'Conversation memory is unavailable.';
      return;
    }
    enabled = result.enabled;
    speaker.options[1].disabled = !result.moonpet;
    if (!result.moonpet && speaker.value === 'moonpet') speaker.value = 'player';
    showSetting();
  }

  function scope(op, extra = {}) {
    return { memory_op: op, npc, speaker: speaker.value, ...extra };
  }

  async function loadHistory(before) {
    const ticket = generation;
    const identity = owner;
    const value = speaker.value;
    const result = await request(scope('history', { before }));
    if (!active(ticket, identity) || value !== speaker.value) return;
    if (!result.ok) {
      status.textContent = 'Couldn’t load the conversation.';
      return;
    }
    const page = (result.turns ?? []).map(turn => {
      const row = document.createElement('li');
      const time = document.createElement('time');
      time.dateTime = new Date(turn.at).toISOString();
      time.textContent = new Date(turn.at).toLocaleString();
      row.append(time);
      for (const [name, text] of [['You', turn.question], ['NPC', turn.reply]]) {
        const line = document.createElement('p');
        line.textContent = name + ' — ' + text;
        row.append(line);
      }
      return row;
    });
    if (before != null) turns.prepend(...page);
    else turns.replaceChildren(...page);
    history.hidden = false;
    history.querySelector('[data-memory-empty]').hidden = Boolean(turns.children.length);
    cursor = result.next;
    older.hidden = cursor == null;
  }

  panel.addEventListener('toggle', () => {
    if (panel.open && npc) void loadSettings();
  });
  save.addEventListener('change', async () => {
    const ticket = generation;
    const identity = owner;
    save.disabled = true;
    const result = await request({ memory_op: 'settings', enabled: save.checked });
    if (!active(ticket, identity)) return;
    if (result.ok) {
      enabled = result.enabled;
      showSetting();
    } else {
      showSetting();
      status.textContent = 'Couldn’t change the saving setting.';
    }
  });
  speaker.addEventListener('change', () => { generation++; clearView(); });
  panel.querySelector('[data-memory-read]').addEventListener('click', () => { void loadHistory(); });
  older.addEventListener('click', () => { if (cursor != null) void loadHistory(cursor); });
  clear.addEventListener('click', () => { confirm.hidden = !confirm.hidden; });
  confirm.addEventListener('click', async () => {
    const ticket = ++generation;
    const identity = owner;
    confirm.disabled = true;
    const result = await request(scope('clear'));
    if (!active(ticket, identity)) return;
    confirm.disabled = false;
    if (result.ok) {
      onClear(owner, npc, speaker.value);
      status.textContent = 'Conversation cleared.';
      clearView();
    } else status.textContent = 'Couldn’t clear the conversation.';
  });

  return {
    open(key) {
      generation++;
      const identity = verifiedOwner();
      if (identity !== owner) {
        enabled = undefined;
        speaker.value = 'player';
        indicator.hidden = true;
      }
      owner = identity;
      npc = key;
      clearView();
      confirm.disabled = false;
      if (panel.open || enabled === undefined) void loadSettings();
    },
    snapshot() {
      return { speaker: speaker.value, turn: crypto.randomUUID() };
    },
    reset() {
      generation++;
      npc = owner = enabled = undefined;
      panel.open = false;
      save.checked = false;
      save.disabled = true;
      indicator.hidden = true;
      speaker.value = 'player';
      confirm.disabled = false;
      status.textContent = '';
      clearView();
    },
  };
}
