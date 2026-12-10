// Creates a short-lived Anam session token so the API key never reaches the
// browser. Pending: BotID, per-IP limits and counting Anam minutes in the budget.
import {getMode} from '@/lib/avatar/budget';
import {readAvatarConfig} from '@/lib/avatar/config';
import {AVATAR_LOCALES, type AvatarLocale} from '@/lib/avatar/protocol';
import {getAvatarRedis} from '@/lib/avatar/redis';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SESSION_TOKEN_URL = 'https://api.anam.ai/v1/auth/session-token';

// Each language has its own clone of Daniel's voice, made from a recording in
// that language. ANAM_VOICE_ID stays as the fallback for both.
function voiceFor(locale: AvatarLocale): string | undefined {
  const perLocale =
    locale === 'es' ? process.env.ANAM_VOICE_ID_ES : process.env.ANAM_VOICE_ID_EN;
  return perLocale?.trim() || process.env.ANAM_VOICE_ID?.trim() || undefined;
}

export async function POST(request: Request) {
  const apiKey = process.env.ANAM_API_KEY?.trim();
  const avatarId = process.env.ANAM_AVATAR_ID?.trim();
  if (!apiKey || !avatarId) {
    return Response.json({ok: false, code: 'paused'}, {status: 503});
  }

  // Video follows the text avatar's budget: only in full mode.
  const config = readAvatarConfig();
  const mode = await getMode(getAvatarRedis(config), config, new Date());
  if (mode !== 'full') {
    return Response.json({ok: false, code: 'paused'}, {status: 503});
  }

  const body: unknown = await request.json().catch(() => null);
  const requested = (body as {locale?: string} | null)?.locale;
  const locale: AvatarLocale = AVATAR_LOCALES.includes(requested as AvatarLocale)
    ? (requested as AvatarLocale)
    : 'en';
  const voiceId = voiceFor(locale);
  if (!voiceId) {
    return Response.json({ok: false, code: 'paused'}, {status: 503});
  }

  const response = await fetch(SESSION_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      personaConfig: {
        name: 'Daniel Tapia avatar',
        avatarId,
        voiceId,
        // The browser streams our own answers; Anam's LLM stays off.
        llmId: 'CUSTOMER_CLIENT_V1',
        languageCode: locale
      },
      sessionOptions: {showAIAvatarDisclosure: true},
      expiresInSeconds: 300
    })
  });

  if (!response.ok) {
    console.error('anam session-token failed', response.status);
    return Response.json({ok: false, code: 'upstream'}, {status: 502});
  }
  const {sessionToken} = (await response.json()) as {sessionToken?: string};
  if (!sessionToken) {
    return Response.json({ok: false, code: 'upstream'}, {status: 502});
  }
  return Response.json(
    {ok: true, sessionToken},
    {headers: {'Cache-Control': 'no-store'}}
  );
}
