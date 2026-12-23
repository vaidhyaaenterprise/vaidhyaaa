import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { LandingFooter, LandingHeader } from '@/components/landing/LandingChrome';
import landingStyles from '@/components/landing/LandingPage.module.css';
import { LandingTopicPage } from '@/components/landing/LandingTopicPages';
import { isLandingTopic, topicTitles } from '@/components/landing/landing-content';

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(topicTitles).map((landingTopic) => ({ landingTopic }));
}

type PublicTopicPageProps = {
  params: Promise<{ landingTopic: string }>;
};

export async function generateMetadata({ params }: PublicTopicPageProps): Promise<Metadata> {
  const { landingTopic } = await params;
  if (!isLandingTopic(landingTopic)) notFound();
  return { title: topicTitles[landingTopic] + ' · Vaidhyaa' };
}

export default async function PublicTopicPage({ params }: PublicTopicPageProps) {
  const { landingTopic } = await params;
  if (!isLandingTopic(landingTopic)) notFound();

  return (
    <div className={landingStyles.landing}>
      <LandingHeader activeTopic={landingTopic} />
      <LandingTopicPage topic={landingTopic} />
      <LandingFooter />
    </div>
  );
}
