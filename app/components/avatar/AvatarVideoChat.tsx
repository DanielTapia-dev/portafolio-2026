'use client';

// Video avatar on the left, the existing chat on the right. The chat's
// streamed answer is piped into Anam, which speaks it with the avatar's face
// and voice. Pending: move COPY into the message files.

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import Image from 'next/image';
import {Loader2, PhoneOff, Video, Volume2, VolumeX} from 'lucide-react';
import {useLocale, useTranslations} from 'next-intl';
import type {AnamClient} from '@anam-ai/js-sdk';
import {
  STATUS_ENDPOINT,
  VIDEO_SESSION_ENDPOINT,
  VIDEO_UNAVAILABLE_ENDPOINT,
  type VideoRefusal
} from '@/lib/avatar/protocol';
import AvatarChat from './AvatarChat';
import type {SpeechSink} from './useAvatarSession';
import {startChromaKey} from './chromaKey';
import {createPhraseBuffer, type PhraseBuffer} from './phrase-buffer';

type TalkStream = ReturnType<AnamClient['createTalkMessageStream']>;
// unavailable: no Anam minutes, not set up or over budget (no button).
// limited: this visitor used today's video sessions (no button).
// busy: Anam's only simultaneous session is taken (the button stays).
type VideoStatus =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'ended'
  | 'error'
  | 'unavailable'
  | 'limited'
  | 'busy';
type NoticeStatus = Exclude<VideoStatus, 'idle' | 'connecting' | 'live'>;
// Statuses a closing connection must not overwrite with 'ended'.
const SETTLED: readonly VideoStatus[] = ['error', 'unavailable', 'limited', 'busy'];

// Anam's refusals when starting a session (ClientError codes in its SDK).
const REFUSALS: Record<string, VideoRefusal> = {
  CLIENT_ERROR_CODE_USAGE_LIMIT_REACHED: 'usage_limit',
  CLIENT_ERROR_CODE_SPEND_CAP_REACHED: 'spend_cap',
  CLIENT_ERROR_CODE_NO_PLAN_FOUND: 'no_plan'
};
const BUSY_CODES = [
  'CLIENT_ERROR_CODE_MAX_CONCURRENT_SESSIONS_REACHED',
  'CLIENT_ERROR_CODE_SERVICE_BUSY'
];

class SessionRefused extends Error {
  constructor(readonly status: NoticeStatus) {
    super(status);
  }
}

const VIDEO_ELEMENT_ID = 'anam-avatar-video';

const COPY = {
  es: {
    start: 'Hablar con video',
    connecting: 'Conectando el video…',
    end: 'Terminar video',
    mute: 'Silenciar',
    unmute: 'Activar sonido',
    ended: 'El video terminó. Puedes seguir por texto o volver a empezar.',
    error: 'No se pudo iniciar el video. El chat de texto sigue funcionando.',
    unavailable:
      'El avatar en video no está disponible en este momento. Puedes seguir conversando por el chat.',
    limited:
      'Ya usaste el video las veces permitidas por hoy. Puedes seguir conversando por el chat.',
    busy: 'El video está ocupado en este momento. Intenta de nuevo en unos minutos o sigue por el chat.',
    hint: 'Escribe tu pregunta a la derecha y te responderé en voz y video.'
  },
  en: {
    start: 'Talk with video',
    connecting: 'Connecting the video…',
    end: 'End video',
    mute: 'Mute',
    unmute: 'Unmute',
    ended: 'The video ended. You can keep going by text or start it again.',
    error: "The video couldn't start. The text chat still works.",
    unavailable:
      "The video avatar isn't available right now. You can keep talking through the chat.",
    limited:
      "You've used the video as many times as allowed today. You can keep talking through the chat.",
    busy: 'The video is busy right now. Try again in a few minutes or keep going in the chat.',
    hint: "Type your question on the right and I'll answer by voice and video."
  }
} as const;

export default function AvatarVideoChat() {
  const t = useTranslations('Ask');
  const locale = useLocale() === 'es' ? 'es' : 'en';
  const copy = COPY[locale];
  const [status, setStatus] = useState<VideoStatus>('idle');
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  // false when WebGL is missing: the raw video (green backdrop) shows instead.
  const [keyed, setKeyed] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clientRef = useRef<AnamClient | null>(null);
  const streamRef = useRef<TalkStream | null>(null);
  // Whole phrases, not raw fragments, go to the voice (see phrase-buffer.ts).
  const phrasesRef = useRef<PhraseBuffer | null>(null);
  // Chunks must reach Anam in order, so each one waits for the previous.
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const statusRef = useRef<VideoStatus>('idle');
  statusRef.current = status;

  const enqueue = useCallback((work: () => Promise<void>) => {
    queueRef.current = queueRef.current.then(work).catch((error) => {
      console.warn('anam talk stream', error);
    });
  }, []);

  const interrupt = useCallback(() => {
    streamRef.current = null;
    phrasesRef.current?.clear();
    phrasesRef.current = null;
    try {
      clientRef.current?.interruptPersona();
    } catch {
      // Not streaming: nothing to interrupt.
    }
  }, []);

  const speech = useMemo<SpeechSink>(
    () => ({
      onStart() {
        const client = clientRef.current;
        if (!client || statusRef.current !== 'live') return;
        if (streamRef.current) interrupt();
        const stream = client.createTalkMessageStream();
        streamRef.current = stream;
        phrasesRef.current = createPhraseBuffer((phrase) =>
          enqueue(() => stream.streamMessageChunk(phrase, false))
        );
      },
      onDelta(text) {
        phrasesRef.current?.push(text);
      },
      onEnd() {
        const stream = streamRef.current;
        if (!stream) return;
        phrasesRef.current?.flush();
        phrasesRef.current = null;
        streamRef.current = null;
        enqueue(() => stream.endMessage());
      },
      onCancel() {
        if (streamRef.current) interrupt();
      }
    }),
    [enqueue, interrupt]
  );

  const stop = useCallback(async () => {
    const client = clientRef.current;
    clientRef.current = null;
    streamRef.current = null;
    phrasesRef.current = null;
    setPlaying(false);
    if (client) await client.stopStreaming().catch(() => {});
  }, []);

  useEffect(() => () => void stop(), [stop]);

  // Say at once when the video cannot start, instead of offering a button
  // that would fail after a few seconds.
  useEffect(() => {
    const controller = new AbortController();
    fetch(STATUS_ENDPOINT, {signal: controller.signal})
      .then((response) => (response.ok ? response.json() : null))
      .then((body: {video?: string} | null) => {
        if (body?.video === 'unavailable') {
          setStatus((current) => (current === 'idle' ? 'unavailable' : current));
        }
      })
      // Keep the button: the session route has the final say.
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Key out the green backdrop while the video plays.
  useEffect(() => {
    if (!playing) return;
    const video = document.getElementById(VIDEO_ELEMENT_ID) as HTMLVideoElement | null;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    let stopKey: (() => void) | null = null;
    try {
      stopKey = startChromaKey(video, canvas);
    } catch (error) {
      console.warn('chroma key', error);
    }
    setKeyed(stopKey !== null);
    return () => stopKey?.();
  }, [playing]);

  const start = useCallback(async () => {
    setStatus('connecting');
    try {
      const response = await fetch(VIDEO_SESSION_ENDPOINT, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({locale})
      });
      const body = (await response.json().catch(() => null)) as {
        sessionToken?: string;
        code?: string;
      } | null;
      if (body?.code === 'unavailable') throw new SessionRefused('unavailable');
      if (body?.code === 'rate_limited') throw new SessionRefused('limited');
      if (!response.ok || !body?.sessionToken) throw new Error('session');

      // Loaded on demand, so the SDK never weighs on the text-only page.
      const {createClient, AnamEvent} = await import('@anam-ai/js-sdk');
      const client = createClient(body.sessionToken, {disableInputAudio: true});
      clientRef.current = client;
      client.addListener(AnamEvent.SESSION_READY, () => {
        setStatus('live');
        // Fixed greeting: says it is an AI before any question.
        enqueue(() => client.talk(t('greeting')));
      });
      client.addListener(AnamEvent.VIDEO_PLAY_STARTED, () => setPlaying(true));
      client.addListener(AnamEvent.CONNECTION_CLOSED, () => {
        clientRef.current = null;
        streamRef.current = null;
        phrasesRef.current = null;
        setPlaying(false);
        setStatus((current) => (SETTLED.includes(current) ? current : 'ended'));
      });
      await client.streamToVideoElement(VIDEO_ELEMENT_ID);
    } catch (error) {
      await stop();
      if (error instanceof SessionRefused) {
        setStatus(error.status);
        return;
      }
      const code = (error as {code?: unknown} | null)?.code;
      const refusal = typeof code === 'string' ? REFUSALS[code] : undefined;
      if (refusal) {
        // Anam is out of minutes: tell the server, so other visitors see the
        // notice at once instead of trying.
        void fetch(VIDEO_UNAVAILABLE_ENDPOINT, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({reason: refusal})
        }).catch(() => {});
        setStatus('unavailable');
        return;
      }
      if (typeof code === 'string' && BUSY_CODES.includes(code)) {
        setStatus('busy');
        return;
      }
      console.warn('anam start', error);
      setStatus('error');
    }
  }, [enqueue, locale, stop, t]);

  const toggleMute = () => {
    const video = document.getElementById(VIDEO_ELEMENT_ID) as HTMLVideoElement | null;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  const live = status === 'live';

  return (
    <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-5 md:items-stretch">
      {/* Phones: the video stays on top while the chat scrolls. */}
      <div className="sticky top-20 z-10 bg-background md:static md:col-span-3 md:bg-transparent">
        <div className="relative h-[38vh] overflow-hidden md:h-[min(calc(100dvh-9rem),40rem)] md:min-h-[30rem]">
          {/* The video keeps playing (it carries the voice) but stays invisible
              while the keyed canvas shows the frames without the backdrop. */}
          <video
            id={VIDEO_ELEMENT_ID}
            autoPlay
            playsInline
            className={`pointer-events-none absolute inset-0 h-full w-full object-contain object-center transition-opacity ${playing && !keyed ? 'opacity-100' : 'opacity-0'}`}
          />
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className={`absolute inset-0 h-full w-full object-contain object-center transition-opacity ${playing && keyed ? 'opacity-100' : 'opacity-0'}`}
          />

          {!playing && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 p-6 text-center">
              <Image
                src="/Profile.jpg"
                alt={t('avatarAlt')}
                width={176}
                height={176}
                className="size-28 rounded-full object-cover md:size-44"
                priority
              />
              {status === 'connecting' ? (
                <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  {copy.connecting}
                </p>
              ) : (
                <>
                  {status !== 'idle' && status !== 'live' && (
                    <p role="status" className="max-w-sm text-sm text-muted-foreground">
                      {copy[status]}
                    </p>
                  )}
                  {/* No button when trying again today cannot work. */}
                  {status !== 'unavailable' && status !== 'limited' && (
                    <button
                      type="button"
                      onClick={() => void start()}
                      className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      <Video size={16} aria-hidden="true" />
                      {copy.start}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {/* Always visible, so nobody mistakes the video for a person. */}
          <span className="absolute left-3 top-3 rounded-full border border-primary/40 bg-background/90 px-2.5 py-0.5 text-xs font-bold text-primary shadow">
            {t('aiBadge')}
          </span>

          {live && (
            <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
              <p className="hidden rounded-lg bg-black/50 px-3 py-1.5 text-xs text-white/90 md:block">
                {copy.hint}
              </p>
              <div className="ml-auto flex gap-2">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? copy.unmute : copy.mute}
                  className="rounded-full bg-black/60 p-2.5 text-white transition-colors hover:bg-black/80"
                >
                  {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                </button>
                <button
                  type="button"
                  onClick={() => void stop().then(() => setStatus('ended'))}
                  aria-label={copy.end}
                  className="rounded-full bg-red-600/90 p-2.5 text-white transition-colors hover:bg-red-600"
                >
                  <PhoneOff size={18} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="md:col-span-2">
        <AvatarChat speech={speech} />
      </div>
    </div>
  );
}
