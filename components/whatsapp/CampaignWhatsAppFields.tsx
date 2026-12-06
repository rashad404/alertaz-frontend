'use client';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/lib/navigation';
import { whatsappApi, type WhatsAppSettings, type WhatsAppTemplate } from '@/lib/api/whatsapp';

export default function CampaignWhatsAppFields({ projectId, value, onChange }: {
  projectId: number; value: WhatsAppSettings; onChange: (value: WhatsAppSettings) => void;
}) {
  const t = useTranslations('whatsapp');
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { whatsappApi.list(projectId).then(data => { setTemplates(data.templates); setConnected(data.connected); }).catch(() => setError(true)); }, [projectId]);
  const selected = templates.find(item => item.id === value.whatsapp_template_id);
  const order = (value.fallback_channels || []).join(',');
  return <div className="space-y-4 rounded-xl border border-gray-200 dark:border-gray-700 p-4 text-gray-900 dark:text-white">
    {!connected && <p className="text-sm text-amber-700 dark:text-amber-300">{t('disconnected')}</p>}
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{t('loadError')}</p>}
    <label className="block text-sm font-medium">{t('template')}
      <select className="mt-2 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-3" value={value.whatsapp_template_id || ''} onChange={e => onChange({ ...value, whatsapp_template_id: e.target.value ? Number(e.target.value) : null })}>
        <option value="">{t('selectTemplate')}</option>
        {templates.map(item => <option key={item.id} value={item.id}>{item.name} ({item.language}) - {item.meta_status}</option>)}
      </select>
    </label>
    {selected && <div className="space-y-2 text-sm"><p className="whitespace-pre-wrap break-words">{selected.body}</p><p className="text-gray-600 dark:text-gray-400">{selected.variables.map((key, i) => `{{${i + 1}}}: ${key}`).join(', ')}</p></div>}
    <Link className="inline-block text-sm text-indigo-600 dark:text-indigo-300 underline" href={`/projects/${projectId}/templates`}>{t('manageTemplates')}</Link>
    <label className="block text-sm font-medium">{t('fallback')}
      <select className="mt-2 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-3" value={order} onChange={e => onChange({ ...value, fallback_channels: e.target.value ? e.target.value.split(',') as ('sms' | 'email')[] : [] })}>
        <option value="">{t('noFallback')}</option><option value="sms,email">{t('smsEmail')}</option><option value="email,sms">{t('emailSms')}</option><option value="sms">{t('sms')}</option><option value="email">{t('email')}</option>
      </select>
    </label>
    <p className="text-sm text-gray-600 dark:text-gray-400">{t('fallbackHelp')}</p>
  </div>;
}
