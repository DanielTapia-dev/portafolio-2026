import {describe, expect, it, vi} from 'vitest';
import type {AvatarConfig} from './config';
import type {Limiter} from './limits';
import {createFakeRedis} from './testing/fake-redis';
import {
  VIDEO_UNAVAILABLE_KEY,
  VIDEO_UNAVAILABLE_SECONDS,
  handleVideoSession,
  handleVideoUnavailable,
  readAnamConfig,
  readVideoAvailability,
  voiceFor,
  type AnamConfig,
  type VideoDeps
} from './video';

const NOW = new Date('2026-12-09T12:00:00Z');

const CONFIG: AvatarConfig = {
  anthropicApiKey: 'key',
  redisUrl: 'https://redis.test',
  redisToken: 'token',
  signingSecret: 's'.repeat(32),
  enabled: true,
  budget: {softUsd: 45, hardUsd: 60, fixedUsd: 0},
  limits: {sessionQuestions: 20, sessionMinutes: 30, ipDaily: 40, ipPerMinute: 6, globalDaily: 500, videoIpDaily: 3, videoGlobalDaily: 20}
};

const ANAM: AnamConfig = {apiKey: 'anam-key', avatarId: 'avatar', voices: {es: 'voice-es', en: 'voice-en', fallback: 'voice-stock'}};

function fakeLimiter(max: number): Limiter {
  const counts = new Map<string, number>();
  return {
    async limit(identifier) {
      const count = (counts.get(identifier) ?? 0) + 1;
      counts.set(identifier, count);
      return {success: count <= max};
    }
  };
}

function setup(overrides: Partial<VideoDeps> = {}) {
  let clock = NOW.getTime();
  const redis = createFakeRedis({now: () => clock});
  const createToken = vi.fn(async () => 'token-123');
  const checkBot = vi.fn(async () => ({isBot: false}));
  const deps: VideoDeps = {
    config: CONFIG,
    anam: ANAM,
    redis,
    limiters: {ipDaily: fakeLimiter(3), globalDaily: fakeLimiter(20)},
    checkBot,
    createToken,
    now: () => new Date(clock),
    log: vi.fn(),
    ...overrides
  };
  return {deps, redis, createToken, checkBot, advance: (seconds: number) => (clock += seconds * 1000)};
}

function sessionRequest(locale: unknown = 'es', ip = '203.0.113.7') {
  return new Request('https://site.test/api/avatar/video/session', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'x-real-ip': ip},
    body: JSON.stringify({locale})
  });
}

function reportRequest(reason: unknown) {
  return new Request('https://site.test/api/avatar/video/unavailable', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({reason})
  });
}

const codeOf = async (response: Response) => ((await response.json()) as {code?: string}).code;

describe('readAnamConfig', () => {
  it('needs the key, the avatar and at least one voice', () => {
    expect(readAnamConfig({ANAM_API_KEY: 'k', ANAM_AVATAR_ID: 'a'})).toBeNull();
    expect(readAnamConfig({ANAM_API_KEY: 'k', ANAM_AVATAR_ID: 'a', ANAM_VOICE_ID_ES: ' '})).toBeNull();
    expect(readAnamConfig({ANAM_API_KEY: 'k', ANAM_AVATAR_ID: 'a', ANAM_VOICE_ID_EN: 'v'})?.voices.en).toBe('v');
  });

  it('picks the voice of the page language, then the fallback', () => {
    expect(voiceFor(ANAM, 'es')).toBe('voice-es');
    expect(voiceFor({...ANAM, voices: {fallback: 'stock'}}, 'en')).toBe('stock');
  });
});

describe('handleVideoSession', () => {
  it('returns a token with the voice of the page language', async () => {
    const {deps, createToken} = setup();
    const response = await handleVideoSession(sessionRequest('es'), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ok: true, sessionToken: 'token-123'});
    expect(createToken).toHaveBeenCalledWith({anam: ANAM, voiceId: 'voice-es', locale: 'es'});
  });

  it('falls back to English for an unknown locale', async () => {
    const {deps, createToken} = setup();
    await handleVideoSession(sessionRequest('fr'), deps);
    expect(createToken).toHaveBeenCalledWith(expect.objectContaining({locale: 'en', voiceId: 'voice-en'}));
  });

  it('turns away bots, and fails closed when BotID breaks', async () => {
    const bot = setup({checkBot: async () => ({isBot: true})});
    expect(await codeOf(await handleVideoSession(sessionRequest(), bot.deps))).toBe('bot');
    expect(bot.createToken).not.toHaveBeenCalled();
    const broken = setup({checkBot: async () => Promise.reject(new Error('down'))});
    expect((await handleVideoSession(sessionRequest(), broken.deps)).status).toBe(403);
  });

  it('is unavailable without Anam or the avatar setup', async () => {
    expect(await codeOf(await handleVideoSession(sessionRequest(), setup({anam: null}).deps))).toBe('unavailable');
    expect(await codeOf(await handleVideoSession(sessionRequest(), setup({config: null}).deps))).toBe('unavailable');
  });

  it('is unavailable once the monthly budget leaves full mode', async () => {
    const {deps, redis, createToken} = setup();
    await redis.set('avatar:spend:2026-12', 46_000_000);
    expect(await codeOf(await handleVideoSession(sessionRequest(), deps))).toBe('unavailable');
    expect(createToken).not.toHaveBeenCalled();
  });

  it('is unavailable while Anam is marked out of minutes', async () => {
    const {deps, redis, createToken} = setup();
    await redis.set(VIDEO_UNAVAILABLE_KEY, 'usage_limit', {ex: VIDEO_UNAVAILABLE_SECONDS});
    const response = await handleVideoSession(sessionRequest(), deps);
    expect(response.status).toBe(503);
    expect(createToken).not.toHaveBeenCalled();
  });

  it('allows three sessions a day per visitor', async () => {
    const {deps} = setup();
    for (let i = 0; i < 3; i++) expect((await handleVideoSession(sessionRequest(), deps)).status).toBe(200);
    const fourth = await handleVideoSession(sessionRequest(), deps);
    expect(fourth.status).toBe(429);
    expect(await codeOf(fourth)).toBe('rate_limited');
    // Another visitor still gets one.
    expect((await handleVideoSession(sessionRequest('es', '198.51.100.9'), deps)).status).toBe(200);
  });

  it('stops every visitor at the global daily limit', async () => {
    const {deps} = setup({limiters: {ipDaily: fakeLimiter(100), globalDaily: fakeLimiter(1)}});
    expect((await handleVideoSession(sessionRequest(), deps)).status).toBe(200);
    expect(await codeOf(await handleVideoSession(sessionRequest('es', '198.51.100.9'), deps))).toBe('rate_limited');
  });

  it('fails closed when the limiters cannot reach Redis', async () => {
    const broken: Limiter = {limit: () => Promise.reject(new Error('redis down'))};
    const {deps, createToken} = setup({limiters: {ipDaily: broken, globalDaily: broken}});
    expect(await codeOf(await handleVideoSession(sessionRequest(), deps))).toBe('unavailable');
    expect(createToken).not.toHaveBeenCalled();
  });

  it('reports upstream when Anam gives no token', async () => {
    const {deps} = setup({createToken: async () => null});
    const response = await handleVideoSession(sessionRequest(), deps);
    expect(response.status).toBe(502);
    expect(await codeOf(response)).toBe('upstream');
  });
});

describe('handleVideoUnavailable', () => {
  it('marks the video unavailable for 15 minutes', async () => {
    const {deps, advance} = setup();
    expect((await handleVideoUnavailable(reportRequest('usage_limit'), deps)).status).toBe(204);
    expect(await readVideoAvailability(deps)).toBe('unavailable');
    advance(VIDEO_UNAVAILABLE_SECONDS - 1);
    expect(await readVideoAvailability(deps)).toBe('unavailable');
    advance(1);
    expect(await readVideoAvailability(deps)).toBe('available');
  });

  it('does not extend the mark with repeated reports', async () => {
    const {deps, advance} = setup();
    await handleVideoUnavailable(reportRequest('spend_cap'), deps);
    advance(VIDEO_UNAVAILABLE_SECONDS - 60);
    await handleVideoUnavailable(reportRequest('spend_cap'), deps);
    advance(60);
    expect(await readVideoAvailability(deps)).toBe('available');
  });

  it('rejects unknown reasons and bots', async () => {
    const {deps} = setup();
    expect((await handleVideoUnavailable(reportRequest('busy'), deps)).status).toBe(400);
    expect(await readVideoAvailability(deps)).toBe('available');
    const bot = setup({checkBot: async () => ({isBot: true})});
    expect((await handleVideoUnavailable(reportRequest('usage_limit'), bot.deps)).status).toBe(403);
    expect(await readVideoAvailability(bot.deps)).toBe('available');
  });
});

describe('readVideoAvailability', () => {
  it('is unavailable when Redis fails', async () => {
    const {deps} = setup({redis: createFakeRedis({failing: true})});
    expect(await readVideoAvailability(deps)).toBe('unavailable');
  });
});
