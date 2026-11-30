import type {
  ApiErrorResponse,
  Friendship,
  FriendsResponse,
  GuestResponse,
  LeaderboardEntry,
  Profile,
  PublicQuestion,
  PublicRoom,
  ScoreHistory,
  SoloAnswerRequest,
  SoloAnswerResponse,
} from '@/types/api';

import { API_URL } from './config';

export const API_BASE_URL = API_URL;

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Серверге қосыла алмадық. Байланысты тексеріңіз.'
    );
  }

  if (!res.ok) {
    let code = 'UNKNOWN_ERROR';
    let message = 'Қате кетті. Қайта көріңіз.';
    try {
      const data = (await res.json()) as ApiErrorResponse;
      if (data?.error) {
        code = data.error.code || code;
        message = data.error.message || message;
      }
    } catch {
      // ignore json parse error
    }
    throw new ApiError(res.status, code, message);
  }

  return (await res.json()) as T;
}

export const api = {
  createGuest(name: string): Promise<GuestResponse> {
    return request<GuestResponse>('/api/auth/guest', {
      method: 'POST',
      body: { name },
    });
  },

  getMe(token: string): Promise<Profile> {
    return request<Profile>('/api/auth/me', { token });
  },

  searchUsers(token: string, query: string): Promise<Profile[]> {
    const encoded = encodeURIComponent(query);
    return request<Profile[]>(`/api/users/search?q=${encoded}`, { token });
  },

  getFriends(token: string): Promise<FriendsResponse> {
    return request<FriendsResponse>('/api/friends', { token });
  },

  sendFriendRequest(token: string, addresseeId: string): Promise<Friendship> {
    return request<Friendship>('/api/friends/request', {
      method: 'POST',
      token,
      body: { addresseeId },
    });
  },

  acceptFriendRequest(token: string, friendshipId: string): Promise<Friendship> {
    return request<Friendship>('/api/friends/accept', {
      method: 'POST',
      token,
      body: { friendshipId },
    });
  },

  getPublicRooms(token: string): Promise<PublicRoom[]> {
    return request<PublicRoom[]>('/api/rooms/public', { token });
  },

  getSoloQuestions(
    token: string,
    topic = 'all',
    limit = 50
  ): Promise<PublicQuestion[]> {
    const params = new URLSearchParams({
      topic,
      limit: String(limit),
    });
    return request<PublicQuestion[]>(`/api/solo/questions?${params.toString()}`, {
      token,
    });
  },

  submitSoloAnswer(
    token: string,
    payload: SoloAnswerRequest
  ): Promise<SoloAnswerResponse> {
    return request<SoloAnswerResponse>('/api/solo/answer', {
      method: 'POST',
      token,
      body: payload,
    });
  },

  submitSoloGame(token: string): Promise<ScoreHistory> {
    return request<ScoreHistory>('/api/solo/submit', {
      method: 'POST',
      token,
      body: {},
    });
  },

  getLeaderboard(
    token: string,
    mode: 'all' | 'solo' | 'multiplayer' | 'blitz_survival' = 'all',
    limit = 50
  ): Promise<LeaderboardEntry[]> {
    const params = new URLSearchParams({ mode, limit: String(limit) });
    return request<LeaderboardEntry[]>(`/api/leaderboard?${params.toString()}`, {
      token,
    });
  },
};
