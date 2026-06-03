import * as Ably from 'ably';
import QRCode from 'qrcode';
import { createAblyClient, getChannel } from './shared/ably.js';
import { renderChart } from './shared/chart.js';
import { renderController } from './shared/controller.js';
import { displayName } from './shared/clientId.js';
import { isValidSessionId } from './shared/sessionId.js';
import {
  VOTE_ANNOTATION_TYPE,
  SUGGESTION_ANNOTATION_TYPE,
  SESSION_KEY,
  PresenterState,
  PollMessage,
  PollType,
  ControlMessage,
  PollOption,
  isControllerKind,
} from './shared/types.js';

let state: PresenterState = 'show-qr';
let channel: Ably.RealtimeChannel | null = null;
let currentPollOptions: PollOption[] = [];
let currentPollType: PollType = 'list';
let currentPollSerial: string | null = null;
let currentPollId: number | null = null;
let currentSummary: Ably.SummaryUniqueValues | null = null;
let suggestListener: ((a: Ably.Annotation) => void) | null = null;
let voteListener: ((a: Ably.Annotation) => void) | null = null;
let acceptingSuggestions = false;

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

function setState(newState: PresenterState) {
  state = newState;
  document.body.dataset.state = newState;
}

function handleMessage(msg: Ably.Message) {
  if (msg.name === 'poll') {
    const data = msg.data as PollMessage;
    const summary = msg.annotations?.summary?.[VOTE_ANNOTATION_TYPE] as Ably.SummaryUniqueValues | undefined;

    if (msg.serial !== currentPollSerial) {
      currentPollOptions = data.options;
      currentPollType = data.type ?? 'list';
      currentPollSerial = msg.serial!;
      currentPollId = data.pollId;
      currentSummary = summary ?? null;

      if (currentPollType === 'suggest') {
        unsubscribeSuggestions();
        unsubscribeVotes();
        $('#suggest-question').textContent = data.question;
        $('#bubble-layer').innerHTML = '';
        subscribeSuggestions();
        setState('suggesting');
      } else {
        unsubscribeSuggestions();
        $('#question').textContent = data.question;
        renderResults();
        setState('live');
        subscribeVotes();
      }
    } else if (summary && currentPollType !== 'suggest') {
      currentSummary = summary;
      renderResults();
    }
  } else if (msg.name === 'control') {
    const data = msg.data as ControlMessage;
    if (data.action === 'end') {
      unsubscribeSuggestions();
      unsubscribeVotes();
      setState('ended');
      return;
    }
    if (data.action === 'reset') {
      unsubscribeSuggestions();
      unsubscribeVotes();
      currentPollSerial = null;
      currentPollId = null;
      currentPollOptions = [];
      currentSummary = null;
      if (data.voterUrl) showQR(data.voterUrl);
      return;
    }
    if (data.action === 'clear-suggestions') {
      $('#bubble-layer').innerHTML = '';
      return;
    }
    if (data.pollId === currentPollId) {
      if (data.action === 'close') {
        if (currentPollType === 'suggest') {
          acceptingSuggestions = false;
        } else {
          setState('results');
        }
      } else if (data.action === 'show-qr') {
        showQR(data.voterUrl!);
      }
    }
  }
}

async function showQR(voterUrl: string) {
  const canvas = $('#qr-canvas') as HTMLCanvasElement;
  await QRCode.toCanvas(canvas, voterUrl, { width: 1000, margin: 2 });
  // qrcode pins an inline 1000px width/height on the canvas, which would
  // override our stylesheet sizing. Clear it so the CSS clamp() wins while
  // the 1000px bitmap stays for crisp rendering.
  canvas.style.width = '';
  canvas.style.height = '';
  setState('show-qr');
}

function renderResults() {
  const chart = $('#chart');
  if (isControllerKind(currentPollType)) {
    chart.classList.add('presenter-controller');
    renderController(currentPollType, chart, currentPollOptions, currentSummary, {
      showHeatmap: true,
      showLeaderBadge: true,
      display: 'percent',
    });
  } else {
    chart.classList.remove('presenter-controller', 'controller', 'controller-dpad');
    renderChart(chart, currentPollOptions, currentSummary, 'percent');
  }
}

function subscribeSuggestions() {
  if (!channel || suggestListener) return;
  acceptingSuggestions = true;
  const handler = (annotation: Ably.Annotation) => {
    if (!acceptingSuggestions) return;
    if (annotation.action === 'annotation.delete') return;
    const text = annotation.name;
    const cid = annotation.clientId;
    if (!text || !cid) return;
    spawnBubble($('#bubble-layer'), text, displayName(cid), { baseMs: 16000, decayPerAlive: 300, minMs: 3000 });
  };
  suggestListener = handler;
  channel.annotations.subscribe(SUGGESTION_ANNOTATION_TYPE, handler);
}

function unsubscribeSuggestions() {
  acceptingSuggestions = false;
  if (channel && suggestListener) {
    channel.annotations.unsubscribe(SUGGESTION_ANNOTATION_TYPE, suggestListener);
  }
  suggestListener = null;
}

function subscribeVotes() {
  if (!channel || voteListener) return;
  const handler = (annotation: Ably.Annotation) => {
    if (annotation.action === 'annotation.delete') return;
    const optionId = annotation.name;
    const cid = annotation.clientId;
    if (!optionId || !cid) return;
    const opt = currentPollOptions.find((o) => o.id === optionId);
    if (!opt) return;
    spawnBubble($('#vote-bubble-layer'), opt.label, displayName(cid), { baseMs: 1500, decayPerAlive: 0, minMs: 1500 });
  };
  voteListener = handler;
  channel.annotations.subscribe(VOTE_ANNOTATION_TYPE, handler);
}

function unsubscribeVotes() {
  if (channel && voteListener) {
    channel.annotations.unsubscribe(VOTE_ANNOTATION_TYPE, voteListener);
  }
  voteListener = null;
}

interface BubbleLifetime {
  baseMs: number;
  decayPerAlive: number;
  minMs: number;
}

function spawnBubble(layer: HTMLElement, text: string, attribution: string, lifetime: BubbleLifetime) {
  const el = document.createElement('div');
  el.className = 'bubble';
  el.innerHTML = `<span class="bubble-text"></span><span class="bubble-attribution"></span>`;
  el.querySelector('.bubble-text')!.textContent = text;
  el.querySelector('.bubble-attribution')!.textContent = attribution;

  const { x, y } = pickBubblePosition();
  el.style.left = `${x}%`;
  el.style.top = `${y}%`;

  const alive = layer.children.length;
  const lifetimeMs = Math.max(lifetime.minMs, lifetime.baseMs - alive * lifetime.decayPerAlive);
  el.style.setProperty('--lifetime', `${lifetimeMs}ms`);
  el.addEventListener('animationend', () => el.remove(), { once: true });

  layer.appendChild(el);
}

function pickBubblePosition(): { x: number; y: number } {
  // Polar around the centre, avoiding the question text in the middle.
  const angle = Math.random() * Math.PI * 2;
  const r = 25 + Math.random() * 20; // 25–45% of half-viewport
  const x = 50 + Math.cos(angle) * r;
  const y = 50 + Math.sin(angle) * r;
  return { x, y };
}

function init() {
  const sessionId = new URLSearchParams(window.location.search).get(SESSION_KEY);
  if (!sessionId || !isValidSessionId(sessionId)) {
    setState('invalid-session');
    return;
  }

  const clientId = `presenter-${crypto.randomUUID().slice(0, 8)}`;
  const ably = createAblyClient(clientId, sessionId, 'presenter');
  channel = getChannel(ably, sessionId, 'presenter');

  channel.subscribe(handleMessage);

  // Carry the presenter's querystring (the session) straight into the voter
  // URL — admin builds the presenter link with the same querystring, so they
  // stay in sync.
  const voterUrl = `${window.location.origin}/${window.location.search}`;
  showQR(voterUrl);

  // Manual-entry fallback: the short URL displayed under the QR for people
  // without a working camera. It already carries just the session, so it
  // matches the QR target.
  const qrLink = $('#presenter-qr-url') as HTMLAnchorElement;
  qrLink.textContent = `${window.location.host}/?${SESSION_KEY}=${sessionId}`;
  qrLink.href = voterUrl;
}

init();
