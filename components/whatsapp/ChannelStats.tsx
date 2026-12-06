'use client';
import { useTranslations, useLocale } from 'next-intl';
export type ChannelStatistics = Record<string, Record<string, number>>;
export default function ChannelStats({ stats }: { stats?: ChannelStatistics }) {
  const t = useTranslations('whatsapp'); const locale = useLocale();
  if (!stats) return null;
  const metrics = ['sent', 'delivered', 'read', 'clicked', 'failed', 'cost'];
  return <section className="my-6 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 text-gray-900 dark:text-white"><h2 className="mb-4 text-lg font-semibold">{t('statistics')}</h2><div className="grid gap-5 lg:grid-cols-3">{['sms', 'email', 'whatsapp'].map(channel => <div key={channel}><h3 className="mb-2 font-medium">{t(channel)}</h3><dl className="space-y-2">{metrics.map(metric => <div key={metric} className="flex justify-between gap-4 text-sm"><dt className="text-gray-600 dark:text-gray-400">{t(metric)}</dt><dd className="tabular-nums">{metric === 'cost' ? new Intl.NumberFormat(locale, { style: 'currency', currency: 'AZN', minimumFractionDigits: 4 }).format(stats[channel]?.[metric] || 0) : (stats[channel]?.[metric] || 0)}</dd></div>)}</dl></div>)}</div></section>;
}
