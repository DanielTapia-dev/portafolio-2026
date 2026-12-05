import {getTranslations, setRequestLocale} from 'next-intl/server';
import type {Locale} from 'next-intl';
import {Sparkles} from 'lucide-react';
import AvatarVideoChat from '@/app/components/avatar/AvatarVideoChat';

const noticeKeys = [
  'ai',
  'storage',
  'processing',
  'personalData',
  'contact'
] as const;

export default async function AskPage({
  params
}: {
  params: Promise<{locale: string}>;
}) {
  const {locale} = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations('Ask');

  return (
    <div className="min-h-screen pt-28 pb-20">
      <div className="mx-auto max-w-6xl space-y-8 px-6">
        <header className="mx-auto max-w-2xl space-y-3 text-center animate-fade-up motion-reduce:animate-none">
          <p className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <Sparkles size={14} aria-hidden="true" />
            {t('eyebrow')}
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl">
            {t('title')}
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground">
            {t('intro')}
          </p>
        </header>

        <AvatarVideoChat />

        <section className="mx-auto max-w-5xl rounded-xl border border-border bg-card/60 p-5">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('notice.title')}
          </h2>
          <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-muted-foreground">
            {noticeKeys.map((key) => (
              <li key={key}>{t(`notice.${key}`)}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
