const errorMessages = {
  connect_telegram: 'Sign in to take part in Waterfront.',
  seat_lost: 'Re-enter Waterfront to take part.',
  story_closed: 'This incident is no longer taking requests.',
  published_map_required: 'Exit the map sandbox to take part in the shared story.',
};
const confirmed = 'Cargo ledger check requested. Follow the Harbor log for the crew’s report.';

export function mountWaterfrontStoryContribution({ log, submit, refresh }) {
  if (typeof submit !== 'function') return { render() {} };
  const section = document.createElement('section');
  section.hidden = true;
  const heading = document.createElement('h4');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Request cargo ledger check';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  section.append(heading, button, status);
  log.insertBefore(section, log.querySelector('ol'));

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
    const requested = choice.requested || choice.storyId === requestedStory;
    const closed = !choice.open || choice.storyId === rejectedStory;
    button.setAttribute('aria-disabled', String(requested || closed || Boolean(submission)));
    if (requested) status.textContent = confirmed;
    else if (closed) status.textContent = errorMessages.story_closed;
    else if (!status.textContent) status.textContent = 'Ask the crew to check the ledger before the meeting.';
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

  return { render };
}
