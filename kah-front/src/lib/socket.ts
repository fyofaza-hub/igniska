import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@/types/api';
import { SOCKET_URL } from './config';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let singletonSocket: AppSocket | null = null;
let activeToken: string | null = null;

/**
 * Returns a single shared Socket.io instance per sessionToken.
 * Safe under React 19 Strict Mode double-mount and Next.js App Router transitions.
 */
export function getOrCreateSocket(sessionToken: string): AppSocket {
  if (singletonSocket && activeToken === sessionToken) {
    if (!singletonSocket.connected && !singletonSocket.active) {
      singletonSocket.connect();
    }
    return singletonSocket;
  }

  if (singletonSocket) {
    singletonSocket.removeAllListeners();
    singletonSocket.disconnect();
    singletonSocket = null;
  }

  activeToken = sessionToken;
  singletonSocket = io(SOCKET_URL, {
    path: '/socket.io',
    auth: { sessionToken },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  return singletonSocket;
}

export function getActiveSocket(): AppSocket | null {
  return singletonSocket;
}

export function disconnectSingletonSocket(): void {
  if (singletonSocket) {
    singletonSocket.removeAllListeners();
    singletonSocket.disconnect();
    singletonSocket = null;
  }
  activeToken = null;
}
