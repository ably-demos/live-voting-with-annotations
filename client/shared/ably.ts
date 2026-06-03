import * as Ably from 'ably';
import { Role } from './types.js';
import { showError, clearError } from './errors.js';

export function createAblyClient(
  clientId: string,
  sessionId: string,
  role: Role,
  extraParams?: Record<string, string>,
): Ably.Realtime {
  const client = new Ably.Realtime({
    authUrl: '/auth',
    authParams: {
      clientId,
      sessionId,
      role,
      ...extraParams,
    },
    clientId,
  });

  client.connection.on('failed', (change) => {
    const reason = change.reason;
    const detail = reason?.cause?.message || reason?.message || 'unknown error';
    showError(`Connection failed: ${detail}`);
  });

  client.connection.on('connected', () => {
    clearError();
  });

  return client;
}

const MODES_BY_ROLE: Record<Role, Ably.ChannelMode[]> = {
  // Admin publishes poll/control messages and subscribes for echo + summaries.
  // Also subscribes to per-annotation events to render the live suggest list.
  admin: ['publish', 'subscribe', 'annotation_subscribe'],
  // Voter only publishes annotations (votes, suggestions) and subscribes for
  // poll/control messages.
  voter: ['subscribe', 'annotation_publish'],
  // Presenter is read-only on both messages and per-annotation events.
  presenter: ['subscribe', 'annotation_subscribe'],
};

export function getChannel(client: Ably.Realtime, sessionId: string, role: Role): Ably.RealtimeChannel {
  const channel = client.channels.get(`voting:${sessionId}`, {
    params: { rewind: '1' },
    modes: MODES_BY_ROLE[role],
  });

  channel.on('failed', (change) => {
    const reason = change.reason;
    const detail = reason?.cause?.message || reason?.message || 'unknown error';
    showError(`Channel error: ${detail}`);
  });

  return channel;
}
