'use client';

import {useCallback, useEffect, useReducer, useRef} from 'react';
import {
  CHAT_ENDPOINT,
  STATUS_ENDPOINT,
  type AvatarLocale,
  type ErrorBody
} from '@/lib/avatar/protocol';
import {readEvents} from '@/lib/avatar/sse';
import {registerAnalyticsProperty, trackEvent} from '@/lib/analytics/events';
import {latencyBucket} from './chat-utils';
import {
  buildRequest,
  canSend,
  initialSession,
  isStatusBody,
  sessionReducer,
  type NoticeCode,
  type SessionAction
} from './session-state';

const LIMIT_CODES: readonly NoticeCode[] = [
  'session_limit',
  'rate_limited',
  'paused'
];

function isErrorBody(value: unknown): value is ErrorBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as ErrorBody).ok === false &&
    typeof (value as ErrorBody).code === 'string'
  );
}

// Optional listener for the answer text as it streams in, e.g. a video avatar
// that speaks it. Each call to onStart is followed by onEnd or onCancel.
export type SpeechSink = {
  onStart(): void;
  onDelta(text: string): void;
  onEnd(): void;
  onCancel(): void;
};

export function useAvatarSession(locale: AvatarLocale, speech?: SpeechSink) {
  const speechRef = useRef(speech);
  useEffect(() => {
    speechRef.current = speech;
  });
  const [state, rawDispatch] = useReducer(sessionReducer, undefined, () =>
    initialSession(crypto.randomUUID())
  );
  // Mirror of the latest state for send(), which must not depend on a render.
  const stateRef = useRef(state);
  // The reducer is pure, so the mirror applies each action itself before
  // dispatching. It then never lags behind: a send right after done already
  // sees the new history and signature.
  const dispatch = useCallback((action: SessionAction) => {
    stateRef.current = sessionReducer(stateRef.current, action);
    rawDispatch(action);
  }, []);
  // Set synchronously so two quick presses cannot start two requests before
  // the first dispatch has rendered.
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(STATUS_ENDPOINT, {signal: controller.signal})
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        if (isStatusBody(body)) dispatch({type: 'mode', mode: body.mode});
      })
      // Keep 'full': the chat endpoint has the final say on the mode.
      .catch(() => {});
    return () => controller.abort();
  }, [dispatch]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    (question: string, placement: 'suggested' | 'typed') => {
      const current = stateRef.current;
      const text = question.trim();
      if (!text || !canSend(current, busyRef.current)) return;
      busyRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;

      // turns is empty only before the first question of a session; a failed
      // first question still counts, so it is not reported twice.
      if (current.turns.length === 0) {
        trackEvent('avatar_conversation_started', {channel: 'text', placement});
        registerAnalyticsProperty('avatar_used');
      }
      const request = buildRequest(current, text, locale);
      dispatch({type: 'send', turnId: crypto.randomUUID(), question: text});

      let speaking = false;
      const fail = (code: NoticeCode) => {
        if (speaking) {
          speaking = false;
          speechRef.current?.onCancel();
        }
        if (controller.signal.aborted) return;
        if (code === 'signature') {
          // The history no longer verifies: start a fresh conversation.
          dispatch({
            type: 'reset',
            sessionId: crypto.randomUUID(),
            notice: 'signature'
          });
          return;
        }
        if (LIMIT_CODES.includes(code)) {
          trackEvent('avatar_limit_reached', {outcome: code});
        }
        dispatch({type: 'fail', code});
      };

      const run = async () => {
        const startedAt = performance.now();
        let firstDeltaAt: number | null = null;
        try {
          const response = await fetch(CHAT_ENDPOINT, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(request),
            signal: controller.signal
          });
          if (!response.ok) {
            const body: unknown = await response.json().catch(() => null);
            return fail(isErrorBody(body) ? body.code : 'upstream');
          }
          if (!response.body) return fail('upstream');

          for await (const event of readEvents(response.body)) {
            if (controller.signal.aborted) return;
            if (event.type === 'delta') {
              firstDeltaAt ??= performance.now();
              if (!speaking) {
                speaking = true;
                speechRef.current?.onStart();
              }
              speechRef.current?.onDelta(event.text);
              dispatch({type: 'delta', text: event.text});
            } else if (event.type === 'done') {
              trackEvent('avatar_question_asked', {
                topic: event.topic,
                channel: 'text',
                latency: latencyBucket(
                  (firstDeltaAt ?? performance.now()) - startedAt
                )
              });
              if (speaking) {
                speaking = false;
                speechRef.current?.onEnd();
              }
              dispatch({type: 'done', event});
              // done closed the session: report it once, like a rejected send.
              if (event.remaining <= 0) {
                trackEvent('avatar_limit_reached', {outcome: 'session_limit'});
              }
              return;
            } else {
              return fail(event.code);
            }
          }
          // The stream ended without done or error: the answer is partial.
          fail('upstream');
        } catch {
          fail('upstream');
        } finally {
          // An abort (reset or unmount) returns early from the loop.
          if (speaking) {
            speaking = false;
            speechRef.current?.onCancel();
          }
          if (abortRef.current === controller) busyRef.current = false;
        }
      };
      void run();
    },
    [locale, dispatch]
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    busyRef.current = false;
    dispatch({type: 'reset', sessionId: crypto.randomUUID()});
  }, [dispatch]);

  return {state, send, reset};
}
