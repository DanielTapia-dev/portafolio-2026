// Server side of the video avatar (Anam): who may open a session, and whether
// the video is available at all. Each session spends Anam minutes, so the route
// applies the same guards as the chat (BotID, per-IP and global limits, the
// monthly budget) and stops offering video while Anam is out of minutes.
import {Ratelimit} from '@upstash/ratelimit';
import {checkBotId} from 'botid/server';
import type {Redis} from '@upstash/redis';
import {getMode} from './budget';
import {readAvatarConfig, type AvatarConfig, type AvatarLimits} from './config';
import {clientIp, hashIp, type Limiter} from './limits';
import {
  AVATAR_LOCALES,
  VIDEO_ERROR_STATUS,
  VIDEO_REFUSALS,
  type AvatarLocale,
  type VideoAvailability,
  type VideoErrorCode,
  type VideoRefusal
} from './protocol';
import {getAvatarRedis, getUpstash, type AvatarRedis} from './redis';

export type AnamConfig = {
  apiKey: string;
  avatarId: string;
  // Daniel's cloned voice per language; fallback covers a missing one.
  voices: {es?: string; en?: string; fallback?: string};
};

export type VideoLimiters = {ipDaily: Limiter; globalDaily: Limiter};

export type VideoDeps = {
  config: AvatarConfig | null;
  anam: AnamConfig | null;
  redis: AvatarRedis | null;
  limiters: VideoLimiters | null;
  checkBot: () => Promise<{isBot: boolean}>;
  createToken: (input: {anam: AnamConfig; voiceId: string; locale: AvatarLocale}) => Promise<string | null>;
  now: () => Date;
  log: (entry: Record<string, unknown>) => void;
};

// Set when Anam refuses a session for lack of minutes or a spend cap. While it
// lives, every visitor sees "video unavailable" at once instead of waiting for
// a connection that will fail. It expires on its own, so the video comes back
// by itself within this time once the plan has minutes again.
export const VIDEO_UNAVAILABLE_KEY = 'avatar:video:unavailable';
export const VIDEO_UNAVAILABLE_SECONDS = 15 * 60;

const blank = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

export function readAnamConfig(env: Record<string, string | undefined> = process.env): AnamConfig | null {
  const apiKey = blank(env.ANAM_API_KEY);
  const avatarId = blank(env.ANAM_AVATAR_ID);
  const voices = {es: blank(env.ANAM_VOICE_ID_ES), en: blank(env.ANAM_VOICE_ID_EN), fallback: blank(env.ANAM_VOICE_ID)};
  if (!apiKey || !avatarId || !(voices.es || voices.en || voices.fallback)) return null;
  return {apiKey, avatarId, voices};
}

export function voiceFor(anam: AnamConfig, locale: AvatarLocale): string | undefined {
  return anam.voices[locale] ?? anam.voices.fallback;
}

export function createVideoLimiters(redis: Redis, limits: AvatarLimits): VideoLimiters {
  // timeout: 0 makes a slow Redis throw instead of letting the request through.
  const build = (prefix: string, max: number) =>
    new Ratelimit({redis, limiter: Ratelimit.slidingWindow(max, '1 d'), prefix: `avatar:rl:${prefix}`, analytics: false, timeout: 0});
  return {ipDaily: build('video-ip-day', limits.videoIpDaily), globalDaily: build('video-global-day', limits.videoGlobalDaily)};
}

// Any doubt (no setup, Redis down, budget past the soft cap) says unavailable.
export async function readVideoAvailability(deps: Pick<VideoDeps, 'config' | 'anam' | 'redis' | 'now'>): Promise<VideoAvailability> {
  const {config, anam, redis} = deps;
  if (!config || !anam || !redis) return 'unavailable';
  if ((await getMode(redis, config, deps.now())) !== 'full') return 'unavailable';
  try {
    return (await redis.get(VIDEO_UNAVAILABLE_KEY)) ? 'unavailable' : 'available';
  } catch {
    return 'unavailable';
  }
}

export async function handleVideoSession(request: Request, deps: VideoDeps): Promise<Response> {
  const fail = (code: VideoErrorCode) => {
    deps.log({code});
    return Response.json({ok: false, code}, {status: VIDEO_ERROR_STATUS[code]});
  };
  const {config, anam, redis, limiters} = deps;
  if (!config || !anam || !redis || !limiters) return fail('unavailable');

  // Fail closed: a BotID outage must not let unverified traffic spend minutes.
  try {
    if ((await deps.checkBot()).isBot) return fail('bot');
  } catch {
    return fail('bot');
  }

  if ((await readVideoAvailability(deps)) === 'unavailable') return fail('unavailable');

  const body: unknown = await request.json().catch(() => null);
  const requested = (body as {locale?: unknown} | null)?.locale;
  const locale: AvatarLocale = AVATAR_LOCALES.includes(requested as AvatarLocale) ? (requested as AvatarLocale) : 'en';
  const voiceId = voiceFor(anam, locale);
  if (!voiceId) return fail('unavailable');

  // Fail closed: if Redis cannot count, no session is opened.
  try {
    const ipKey = hashIp(clientIp(request.headers), config.signingSecret);
    if (!(await limiters.ipDaily.limit(ipKey)).success) return fail('rate_limited');
    if (!(await limiters.globalDaily.limit('global')).success) return fail('rate_limited');
  } catch {
    return fail('unavailable');
  }

  const sessionToken = await deps.createToken({anam, voiceId, locale}).catch(() => null);
  if (!sessionToken) return fail('upstream');
  deps.log({code: 'ok', locale});
  return Response.json({ok: true, sessionToken}, {headers: {'Cache-Control': 'no-store'}});
}

// The browser reports that Anam refused to start a session for lack of minutes.
// The report cannot be verified, so it can only switch the video off for
// VIDEO_UNAVAILABLE_SECONDS, never longer: a repeated report does not extend it.
export async function handleVideoUnavailable(request: Request, deps: VideoDeps): Promise<Response> {
  const {config, redis} = deps;
  if (!config || !redis) return new Response(null, {status: 204});
  try {
    if ((await deps.checkBot()).isBot) return Response.json({ok: false, code: 'bot'}, {status: 403});
  } catch {
    return Response.json({ok: false, code: 'bot'}, {status: 403});
  }
  const body: unknown = await request.json().catch(() => null);
  const reason = (body as {reason?: unknown} | null)?.reason;
  if (!VIDEO_REFUSALS.includes(reason as VideoRefusal)) {
    return Response.json({ok: false, code: 'invalid'}, {status: 400});
  }
  try {
    await redis.set(VIDEO_UNAVAILABLE_KEY, reason as string, {ex: VIDEO_UNAVAILABLE_SECONDS, nx: true});
  } catch {
    // Nothing to do: the next visitor will try and report again.
  }
  deps.log({code: 'video_unavailable', reason});
  return new Response(null, {status: 204});
}

const SESSION_TOKEN_URL = 'https://api.anam.ai/v1/auth/session-token';

// Creates a short-lived Anam session token, so the API key never reaches the
// browser. The browser streams our own answers; Anam's LLM stays off.
export async function createAnamToken(input: {anam: AnamConfig; voiceId: string; locale: AvatarLocale}): Promise<string | null> {
  const response = await fetch(SESSION_TOKEN_URL, {
    method: 'POST',
    headers: {Authorization: `Bearer ${input.anam.apiKey}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      personaConfig: {
        name: 'Daniel Tapia avatar',
        avatarId: input.anam.avatarId,
        voiceId: input.voiceId,
        llmId: 'CUSTOMER_CLIENT_V1',
        languageCode: input.locale
      },
      sessionOptions: {showAIAvatarDisclosure: true},
      // Matches the Starter plan's 5-minute conversations.
      expiresInSeconds: 300
    })
  });
  if (!response.ok) {
    console.error('anam session-token failed', response.status);
    return null;
  }
  const {sessionToken} = (await response.json()) as {sessionToken?: string};
  return sessionToken ?? null;
}

let limitersCache: {key: string; limiters: VideoLimiters} | null = null;

export function defaultVideoDeps(): VideoDeps {
  const config = readAvatarConfig();
  let limiters: VideoLimiters | null = null;
  if (config) {
    // Built once per process, as the limiters keep their own sliding windows.
    const key = `${config.redisUrl}|${config.redisToken}|${config.limits.videoIpDaily}|${config.limits.videoGlobalDaily}`;
    if (limitersCache?.key !== key) {
      limitersCache = {key, limiters: createVideoLimiters(getUpstash(config), config.limits)};
    }
    limiters = limitersCache.limiters;
  }
  return {
    config,
    anam: readAnamConfig(),
    redis: getAvatarRedis(config),
    limiters,
    checkBot: () => checkBotId(),
    createToken: createAnamToken,
    now: () => new Date(),
    log: (entry) => console.info(JSON.stringify({scope: 'avatar-video', ...entry}))
  };
}
