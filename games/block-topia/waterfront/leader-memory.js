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
  let settingsGeneration = 0;
  let settingsBusy = false;
  let cursor;

  const verifiedOwner = () => window.MOONBOYS_IDENTITY?.getTelegramId?.();
  const active = (ticket, identity) => generation === ticket && identity && verifiedOwner() === identity;
  const showSetting = () => {
    save.disabled = settingsBusy || enabled === undefined;
    save.checked = enabled === true;
    status.textContent = enabled ? 'Saving is on for your account.' : 'Saving is off for your account.';
    indicator.textContent = enabled ? 'Saving new exchanges to your private history.' : '';
    indicator.hidden = enabled !== true;
  };
  const clearView = () => {
    turns.replaceChildren();
    history.hidden = older.hidden = confirm.hidden = true;
    confirm.disabled = false;
    cursor = null;
  };

  function changeSpeaker(value) {
    if (value) speaker.value = value;
    generation++;
    clearView();
  }

  async function updateSettings(change) {
    if (!owner || settingsBusy) return;
    const ticket = ++settingsGeneration;
    const identity = owner;
    settingsBusy = true;
    save.disabled = true;
    const result = await request({ memory_op: 'settings', enabled: change });
    if (settingsGeneration !== ticket || owner !== identity || verifiedOwner() !== identity) return;
    settingsBusy = false;
    if (!result.ok) {
      showSetting();
      status.textContent = change === undefined ? 'Conversation memory is unavailable.' : 'Couldn’t change the saving setting.';
      return;
    }
    enabled = result.enabled;
    speaker.options[1].disabled = !result.moonpet;
    if (!result.moonpet && speaker.value === 'moonpet') changeSpeaker('player');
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
    if (panel.open && npc) void updateSettings();
  });
  save.addEventListener('change', () => { void updateSettings(save.checked); });
  speaker.addEventListener('change', () => changeSpeaker());
  panel.querySelector('[data-memory-read]').addEventListener('click', () => { void loadHistory(); });
  older.addEventListener('click', () => { if (cursor != null) void loadHistory(cursor); });
  clear.addEventListener('click', () => { confirm.hidden = !confirm.hidden; });
  confirm.addEventListener('click', async () => {
    const ticket = ++generation;
    const identity = owner;
    const clearing = scope('clear');
    confirm.disabled = true;
    const result = await request(clearing);
    if (result.ok && owner === identity && verifiedOwner() === identity) {
      onClear(identity, clearing.npc, clearing.speaker);
    }
    if (!active(ticket, identity)) return;
    confirm.disabled = false;
    if (result.ok) {
      status.textContent = 'Conversation cleared.';
      clearView();
    } else status.textContent = 'Couldn’t clear the conversation.';
  });

  return {
    open(key) {
      generation++;
      const identity = verifiedOwner();
      if (identity !== owner) {
        settingsGeneration++;
        settingsBusy = false;
        enabled = undefined;
        speaker.value = 'player';
        speaker.options[1].disabled = true;
        save.checked = false;
        save.disabled = true;
        status.textContent = '';
        indicator.hidden = true;
      }
      owner = identity;
      npc = key;
      clearView();
      if (panel.open || enabled === undefined) void updateSettings();
    },
    snapshot() {
      return { speaker: speaker.value, turn: crypto.randomUUID() };
    },
    reset() {
      generation++;
      settingsGeneration++;
      settingsBusy = false;
      npc = owner = enabled = undefined;
      panel.open = false;
      save.checked = false;
      save.disabled = true;
      indicator.hidden = true;
      speaker.value = 'player';
      speaker.options[1].disabled = true;
      status.textContent = '';
      clearView();
    },
  };
}
