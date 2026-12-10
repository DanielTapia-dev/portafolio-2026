// Wire types shared by the chat route and the browser client.
// Keep this file free of server-only and Node-only imports.

export const AVATAR_LOCALES = ['en', 'es'] as const;
export type AvatarLocale = (typeof AVATAR_LOCALES)[number];

export type ChatMessage = {role: 'user' | 'assistant'; text: string};

export type ChatRequest = {
  sessionId: string;
  locale: AvatarLocale;
  messages: ChatMessage[];
  signature: string | null;
};

export type AvatarMode = 'full' | 'text-only' | 'paused';

export const TOPICS = [
  'experience',
  'projects',
  'stack',
  'leadership',
  'certifications',
  'education',
  'languages',
  'location_relocation',
  'work_style',
  'salary',
  'availability_visa',
  'contact',
  'about_avatar',
  'off_topic',
  'other',
] as const;
export type Topic = (typeof TOPICS)[number] | 'unknown';

export const CHAT_LIMITS = {
  maxBodyBytes: 32 * 1024,
  userTextMax: 500,
  assistantTextMax: 4000,
  maxUserMessages: 20,
} as const;

export type PreStreamErrorCode =
  | 'invalid'
  | 'bot'
  | 'signature'
  | 'session_limit'
  | 'rate_limited'
  | 'paused'
  | 'upstream';
export type StreamErrorCode = 'upstream' | 'refusal';

export const ERROR_STATUS: Record<PreStreamErrorCode, number> = {
  invalid: 400,
  bot: 403,
  signature: 409,
  session_limit: 429,
  rate_limited: 429,
  paused: 503,
  upstream: 502,
};

export type ChatEvent =
  | {type: 'delta'; text: string}
  | {
      type: 'done';
      signature: string;
      topic: Topic;
      lang: string;
      mode: AvatarMode;
      remaining: number;
    }
  | {type: 'error'; code: StreamErrorCode};

export type ErrorBody = {ok: false; code: PreStreamErrorCode};
// video is 'unavailable' when the video avatar cannot start: not set up, the
// text avatar is not in full mode, or Anam recently refused for lack of minutes.
export type VideoAvailability = 'available' | 'unavailable';
export type StatusBody = {mode: AvatarMode; video?: VideoAvailability};

export const CHAT_ENDPOINT = '/api/avatar/chat';
export const STATUS_ENDPOINT = '/api/avatar/status';
export const VIDEO_SESSION_ENDPOINT = '/api/avatar/video/session';
export const VIDEO_UNAVAILABLE_ENDPOINT = '/api/avatar/video/unavailable';

// Why the video session route said no. unavailable: no minutes, not set up or
// over budget; rate_limited: this visitor or the whole site used today's video
// sessions.
export type VideoErrorCode = 'bot' | 'rate_limited' | 'unavailable' | 'upstream';
export const VIDEO_ERROR_STATUS: Record<VideoErrorCode, number> = {
  bot: 403,
  rate_limited: 429,
  unavailable: 503,
  upstream: 502,
};

// What Anam said when it refused to start a session, as the browser reports it.
export const VIDEO_REFUSALS = ['usage_limit', 'spend_cap', 'no_plan'] as const;
export type VideoRefusal = (typeof VIDEO_REFUSALS)[number];
