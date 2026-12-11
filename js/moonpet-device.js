(function () {
  'use strict';

  const identity = window.MOONBOYS_IDENTITY;
  const config = window.MOONBOYS_API || {};
  const api = typeof config.getApiBase === 'function' ? config.getApiBase({ mode: 'write' }) : config.BASE_URL;
  const message = document.getElementById('device-message');
  const signIn = document.getElementById('device-sign-in');
  const form = document.getElementById('device-pair');
  const codeInput = document.getElementById('device-code');
  const management = document.getElementById('device-management');
  const refresh = document.getElementById('device-refresh');
  const listStatus = document.getElementById('device-list-status');
  const list = document.getElementById('device-list');
  const pairingCode = /^[2-9A-HJ-NP-Z]{8}$/;
  const deviceId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  let owner = null;
  let operation = null;

  if (!identity || !api) {
    message.textContent = 'Moonpet pairing is unavailable on this page.';
    return;
  }

  function setOwner(next) {
    if (next !== owner) {
      codeInput.value = '';
      list.replaceChildren();
      listStatus.textContent = '';
    }
    owner = next;
    signIn.hidden = Boolean(owner);
    form.hidden = !owner;
    management.hidden = !owner;
  }

  function setBusy(busy) {
    for (const control of document.querySelectorAll('#device-sign-in, #device-pair input, #device-pair button, #device-management button')) {
      control.disabled = busy;
    }
  }

  function describeError(error) {
    if (error.status === 401) return 'Sign in with Telegram to manage your Moonpet devices.';
    if (error.code === 'telegram_group_membership_required') return 'Join the required Telegram group before pairing your device.';
    if (error.code === 'pair_code_unavailable') return 'This code is unavailable. Get a fresh code from your device and check your paired device list.';
    if (error.code === 'device_not_found') return 'This device is already unpaired or is no longer on this account. Refresh the device list.';
    if (error.status === 429) return 'Too many requests. Wait a minute and try again.';
    return 'Moonpet pairing is temporarily unavailable. Try again.';
  }

  async function post(endpoint, body, auth, signal) {
    const response = await fetch(api.replace(/\/$/, '') + '/telegram-pets/device/' + endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ ...body, telegram_auth: auth }), signal,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true) {
      throw Object.assign(new Error('Moonpet device request failed'), { status: response.status, code: result?.error });
    }
    return result;
  }

  async function withSession(work) {
    if (operation) return;
    const originalOwner = owner;
    const request = new AbortController();
    operation = request;
    setBusy(true);
    const timeout = window.setTimeout(() => request.abort(), 15000);
    try {
      const auth = await identity.getFreshTelegramAuth();
      if (request.signal.aborted) return;
      const verifiedOwner = auth?.id && auth?.hash ? String(auth.id) : null;
      if (!verifiedOwner || String(identity.getTelegramId()) !== verifiedOwner) {
        setOwner(null);
        message.textContent = 'Sign in with Telegram to manage your Moonpet devices.';
        return;
      }
      setOwner(verifiedOwner);
      if (originalOwner && originalOwner !== verifiedOwner) {
        message.textContent = 'Your Telegram account changed. Review the current account before pairing or unpairing.';
        await loadList(auth, request.signal);
        return;
      }
      await work(auth, request.signal);
    } catch (error) {
      if (operation !== request) return;
      if (error.status === 401) setOwner(null);
      message.textContent = describeError(error);
    } finally {
      window.clearTimeout(timeout);
      if (operation === request) {
        operation = null;
        setBusy(false);
        if (request.signal.aborted) message.textContent = 'The request timed out. Refresh the device list before trying again.';
      }
    }
  }

  function showDevices(devices) {
    const rows = devices.map(device => {
      const item = document.createElement('li');
      const details = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = 'ESP32 device ' + device.device_id.slice(-6).toUpperCase();
      const date = document.createElement('small');
      date.textContent = 'Paired ' + new Date(device.paired_at).toLocaleDateString();
      details.append(name, date);
      const unpair = document.createElement('button');
      unpair.type = 'button';
      unpair.className = 'terminal-button';
      unpair.textContent = 'Unpair';
      unpair.setAttribute('aria-label', 'Unpair ' + name.textContent);
      unpair.disabled = true;
      unpair.addEventListener('click', async () => {
        await withSession(async (auth, signal) => {
          await post('revoke', { device_id: device.device_id }, auth, signal);
          if (signal.aborted) return;
          item.remove();
          message.textContent = 'Device unpaired.';
          await loadList(auth, signal);
        });
        if (!item.isConnected && !management.hidden) refresh.focus();
      });
      item.append(details, unpair);
      return item;
    });
    list.replaceChildren(...rows);
    listStatus.textContent = rows.length ? '' : 'You have no paired devices.';
  }

  async function loadList(auth, signal) {
    const result = await post('devices', {}, auth, signal);
    if (signal.aborted) return;
    if (!Array.isArray(result.devices)) throw new Error('Invalid Moonpet device list');
    showDevices(result.devices.filter(device => deviceId.test(device?.device_id || '') && Number.isFinite(device.paired_at)));
  }

  function updateDevices() {
    return withSession(async (auth, signal) => {
      message.textContent = '';
      await loadList(auth, signal);
    });
  }

  function resetOnIdentityChange() {
    if (!owner || owner === String(identity.getTelegramId())) return;
    operation?.abort();
    operation = null;
    setBusy(false);
    setOwner(null);
    void updateDevices();
  }

  signIn.addEventListener('click', () => identity.loginWithTelegram());
  refresh.addEventListener('click', updateDevices);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const code = codeInput.value.toUpperCase().replace(/[ -]/g, '');
    if (!pairingCode.test(code)) {
      message.textContent = 'Enter the 8 characters shown on your device.';
      codeInput.focus();
      return;
    }
    void withSession(async (auth, signal) => {
      await post('pair/approve', { code }, auth, signal);
      if (signal.aborted) return;
      codeInput.value = '';
      message.textContent = 'Device paired. Your Moonpet will open on the device.';
      await loadList(auth, signal);
    });
  });
  window.addEventListener('moonboys:identity-change', resetOnIdentityChange);
  window.addEventListener('storage', resetOnIdentityChange);
  void updateDevices();
}());
