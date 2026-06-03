import * as Ably from 'ably';
import { createAblyClient, getChannel } from './shared/ably.js';
import { renderChart } from './shared/chart.js';
import { renderController } from './shared/controller.js';
import { voterClientId } from './shared/clientId.js';
import { showError } from './shared/errors.js';
import { isValidSessionId } from './shared/sessionId.js';
import {
  VOTE_ANNOTATION_TYPE,
  SUGGESTION_ANNOTATION_TYPE,
  SESSION_KEY,
  VoterState,
  PollMessage,
  PollType,
  ControlMessage,
  PollOption,
  isControllerKind,
} from './shared/types.js';

let state: VoterState = 'enter-name';
let channel: Ably.RealtimeChannel;
let clientId: string;
let currentPollOptions: PollOption[] = [];
let currentPollType: PollType = 'list';
let currentPollSerial: string | null = null;
let currentPollId: number | null = null;
let currentSummary: Ably.SummaryUniqueValues | null = null;
let myVote: string | null = null;

let sessionId: string;

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

function setState(newState: VoterState) {
  state = newState;
  document.body.dataset.state = newState;
  const statusEl = document.getElementById('status-text');
  if (statusEl) {
    statusEl.textContent =
      newState === 'voted' ? 'Vote recorded! Tap another option to change your vote.' :
      newState === 'results' ? 'Voting closed' : '';
  }
}

interface SavedSession {
  clientId: string;
  name: string;
}

const sessionKey = (sid: string) => `voter-session-${sid}`;
const voteKey = (sid: string, pollId: number) => `voter-vote-${sid}-${pollId}`;
const suggestionsKey = (sid: string, pollId: number) => `voter-suggestions-${sid}-${pollId}`;

function loadSavedSession(sid: string): SavedSession | null {
  try {
    const raw = sessionStorage.getItem(sessionKey(sid));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function loadSavedVote(sid: string, pollId: number): string | null {
  try {
    return sessionStorage.getItem(voteKey(sid, pollId));
  } catch {
    return null;
  }
}

function saveVote(sid: string, pollId: number, optionId: string) {
  try {
    sessionStorage.setItem(voteKey(sid, pollId), optionId);
  } catch {}
}

function loadSavedSuggestions(sid: string, pollId: number): string[] {
  try {
    const raw = sessionStorage.getItem(suggestionsKey(sid, pollId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function appendSavedSuggestion(sid: string, pollId: number, text: string) {
  try {
    const existing = loadSavedSuggestions(sid, pollId);
    existing.push(text);
    sessionStorage.setItem(suggestionsKey(sid, pollId), JSON.stringify(existing));
  } catch {}
}

function connectAndWait(name: string, existingClientId?: string) {
  clientId = existingClientId ?? voterClientId(name);
  try {
    sessionStorage.setItem(sessionKey(sessionId), JSON.stringify({ clientId, name }));
  } catch {}

  $('#display-name').textContent = name;

  const ably = createAblyClient(clientId, sessionId, 'voter');
  channel = getChannel(ably, sessionId, 'voter');
  channel.subscribe(handleMessage);
  setState('waiting');
}

function handleMessage(msg: Ably.Message) {
  if (msg.name === 'poll') {
    const data = msg.data as PollMessage;
    const summary = msg.annotations?.summary?.[VOTE_ANNOTATION_TYPE] as Ably.SummaryUniqueValues | undefined;

    if (msg.serial !== currentPollSerial) {
      // New poll (or rewound message after refresh).
      currentPollOptions = data.options;
      currentPollType = data.type ?? 'list';
      currentPollSerial = msg.serial!;
      currentPollId = data.pollId;
      currentSummary = summary ?? null;

      if (currentPollType === 'suggest') {
        myVote = null;
        renderSuggestPoll(data);
        setState('suggesting');
        setSuggestFormDisabled(false);
      } else {
        myVote = loadSavedVote(sessionId, data.pollId);
        renderPoll(data);
        if (myVote) {
          setState('voted');
          highlightVote(myVote);
        } else {
          setState('voting');
        }
      }
    } else if (summary && currentPollType !== 'suggest') {
      // Annotation summary update for the current poll.
      currentSummary = summary;
      renderResults();
    }
  } else if (msg.name === 'control') {
    const data = msg.data as ControlMessage;
    if (data.action === 'end') {
      clearVoterStorage(sessionId);
      setState('ended');
      return;
    }
    if (data.action === 'reset') {
      currentPollSerial = null;
      currentPollId = null;
      currentPollOptions = [];
      currentSummary = null;
      myVote = null;
      setState('waiting');
      return;
    }
    if (data.pollId === currentPollId) {
      if (data.action === 'close') {
        setState('waiting');
      }
    }
  }
}

function clearVoterStorage(sid: string) {
  try {
    sessionStorage.removeItem(sessionKey(sid));
    const prefixes = [`voter-vote-${sid}-`, `voter-suggestions-${sid}-`];
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key && prefixes.some((p) => key.startsWith(p))) sessionStorage.removeItem(key);
    }
  } catch {}
}

function renderSuggestPoll(data: PollMessage) {
  $('#suggest-question').textContent = data.question;
  const input = $('#suggest-input') as HTMLInputElement;
  input.value = '';
  renderMySuggestions(loadSavedSuggestions(sessionId, data.pollId));
}

function renderMySuggestions(items: string[]) {
  const list = $('#my-suggestions');
  const heading = $('#my-suggestions-heading');
  list.innerHTML = '';
  for (const text of items) {
    const li = document.createElement('li');
    li.textContent = text;
    list.appendChild(li);
  }
  heading.classList.toggle('hidden', items.length === 0);
}

function setSuggestFormDisabled(disabled: boolean) {
  const input = $('#suggest-input') as HTMLInputElement;
  const submit = ($('#suggest-form') as HTMLFormElement).querySelector('button') as HTMLButtonElement;
  input.disabled = disabled;
  submit.disabled = disabled;
  if (disabled) input.placeholder = 'Suggestions closed';
  else input.placeholder = 'Type a suggestion…';
}

async function castSuggestion(text: string) {
  if (!currentPollSerial || currentPollId === null) return;
  try {
    await channel.annotations.publish(currentPollSerial, {
      type: SUGGESTION_ANNOTATION_TYPE,
      name: text,
    });
    appendSavedSuggestion(sessionId, currentPollId, text);
    renderMySuggestions(loadSavedSuggestions(sessionId, currentPollId));
  } catch (err: any) {
    showError(`Failed to submit: ${err.message || err}`);
  }
}

function renderControllerForVoter(selectedId: string | null) {
  if (!isControllerKind(currentPollType)) return;
  renderController(currentPollType, $('#options'), currentPollOptions, currentSummary, {
    clickable: state !== 'results',
    onClick: castVote,
    selectedId,
    showHeatmap: false,
    showLeaderBadge: false,
    display: 'percent',
  });
}

function renderPoll(data: PollMessage) {
  $('#question').textContent = data.question;

  const optionsEl = $('#options');
  const chartEl = $('#chart');

  if (isControllerKind(currentPollType)) {
    chartEl.innerHTML = '';
    chartEl.classList.add('hidden');
    optionsEl.innerHTML = '';
    optionsEl.classList.remove('options-grid');
    renderControllerForVoter(myVote);
  } else {
    chartEl.classList.remove('hidden');
    optionsEl.classList.remove('controller', 'controller-dpad');
    optionsEl.classList.add('options-grid');
    optionsEl.innerHTML = '';
    for (const opt of data.options) {
      const btn = document.createElement('button');
      btn.className = 'vote-button';
      btn.dataset.optionId = opt.id;
      btn.textContent = opt.label;
      btn.addEventListener('click', () => castVote(opt.id));
      optionsEl.appendChild(btn);
    }
    renderChart(chartEl, currentPollOptions, currentSummary, 'percent');
  }
}

function renderResults() {
  if (isControllerKind(currentPollType)) {
    renderControllerForVoter(myVote);
  } else {
    renderChart($('#chart'), currentPollOptions, currentSummary, 'percent');
  }
}

function highlightVote(optionId: string) {
  if (isControllerKind(currentPollType)) {
    renderControllerForVoter(optionId);
  } else {
    document.querySelectorAll('.vote-button').forEach((btn) => {
      (btn as HTMLElement).classList.toggle('selected', (btn as HTMLElement).dataset.optionId === optionId);
    });
  }
}

async function castVote(optionId: string) {
  if (!currentPollSerial || state === 'results') return;

  try {
    await channel.annotations.publish(currentPollSerial, {
      type: VOTE_ANNOTATION_TYPE,
      name: optionId,
    });
    myVote = optionId;
    if (currentPollId !== null) saveVote(sessionId, currentPollId, optionId);
    highlightVote(optionId);
    setState('voted');
  } catch (err: any) {
    showError(`Failed to vote: ${err.message || err}`);
  }
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  sessionId = params.get(SESSION_KEY) ?? '';
  if (!sessionId) {
    setState('no-session');
    return;
  }
  if (!isValidSessionId(sessionId)) {
    setState('invalid-session');
    return;
  }

  $('#session-name').textContent = sessionId;

  const suggestForm = $('#suggest-form') as HTMLFormElement;
  suggestForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#suggest-input') as HTMLInputElement;
    const text = input.value.trim();
    if (!text) return;
    castSuggestion(text);
    input.value = '';
    input.focus();
  });

  const saved = loadSavedSession(sessionId);
  if (saved) {
    connectAndWait(saved.name, saved.clientId);
    return;
  }

  setState('enter-name');
  const nameInput = $('#name-input') as HTMLInputElement;
  nameInput.focus();

  const form = $('#name-form') as HTMLFormElement;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;
    connectAndWait(name);
  });
}

init();
