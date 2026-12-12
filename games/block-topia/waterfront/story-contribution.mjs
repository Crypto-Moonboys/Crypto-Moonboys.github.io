const errorMessages = {
  connect_telegram: 'Sign in to take part in Waterfront.',
  seat_lost: 'Re-enter Waterfront to take part.',
  story_closed: 'This incident is no longer taking requests.',
  published_map_required: 'Exit the map sandbox to take part in the shared story.',
};
const actions = {
  'crate-ledger': { button: 'Request cargo ledger check', purpose: 'Ask the crew to check the ledger before the meeting.', receipt: 'Cargo ledger check requested.' },
  'wall-credit-photo': { button: 'Request wall credit check', purpose: 'Ask the crew to check the original photo and credit record before the meeting.', receipt: 'Wall credit check requested.' },
  'lamp-handover': { button: 'Request lamp handover check', purpose: 'Ask the crew to check the lamp handover notes before the meeting.', receipt: 'Lamp handover check requested.' },
};

export function mountWaterfrontStoryContribution({ log, submit, refresh }) {
  if (typeof submit !== 'function') return { render() {} };
  const list = document.createElement('div');
  const cards = new Map();
  log.insertBefore(list, log.querySelector('ol'));

  return {
    render(incoming) {
      const choices = Array.isArray(incoming) ? incoming : incoming ? [incoming] : [];
      const seen = new Set();
      for (const choice of choices) {
        if (!Number.isInteger(choice.storyId) || seen.has(choice.storyId)) continue;
        seen.add(choice.storyId);
        if (!cards.has(choice.storyId)) cards.set(choice.storyId, mountChoice(list, submit, refresh));
        cards.get(choice.storyId).render(choice);
      }
      for (const [id, card] of cards) {
        if (seen.has(id)) continue;
        if (card.element.contains(document.activeElement)) log.querySelector('summary')?.focus();
        card.render(null);
        card.element.remove();
        cards.delete(id);
      }
    },
  };
}

function mountChoice(list, submit, refresh) {
  const section = document.createElement('section');
  section.hidden = true;
  const heading = document.createElement('h4');
  const button = document.createElement('button');
  button.type = 'button';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  section.append(heading, button, status);
  list.append(section);

  let choice;
  let requestedStory;
  let rejectedStory;
  let submission;

  function render(incoming) {
    if (choice?.storyId !== incoming?.storyId) {
      submission = undefined;
      status.textContent = '';
    }
    choice = incoming;
    section.hidden = !choice;
    if (!choice) return;
    heading.textContent = choice.title;
    const action = Object.hasOwn(actions, choice.action) ? actions[choice.action] : actions['crate-ledger'];
    button.textContent = action.button;
    const requested = choice.requested || choice.storyId === requestedStory;
    const closed = !choice.open || choice.storyId === rejectedStory;
    button.setAttribute('aria-disabled', String(requested || closed || Boolean(submission)));
    if (requested) status.textContent = action.receipt + ' Follow the Harbor log for the crew’s report.';
    else if (closed) status.textContent = errorMessages.story_closed;
    else if (!status.textContent) status.textContent = action.purpose;
  }

  button.addEventListener('click', async () => {
    if (!choice || button.getAttribute('aria-disabled') === 'true') return;
    const turn = { storyId: choice.storyId };
    submission = turn;
    button.setAttribute('aria-disabled', 'true');
    status.textContent = 'Sending your request…';
    let response;
    try { response = await submit(turn.storyId); }
    catch { /* Request errors can be retried. */ }
    if (submission !== turn) return;
    submission = undefined;
    if (response?.ok && response.contribution?.storyId === turn.storyId) {
      requestedStory = turn.storyId;
      render(response.contribution);
      refresh?.();
      return;
    }
    if (response?.error === 'story_closed') rejectedStory = turn.storyId;
    status.textContent = errorMessages[response?.error] ?? 'Your request could not be sent. Try again.';
    render(choice);
    if (response?.error === 'story_closed') refresh?.();
  });

  return { element: section, render };
}
