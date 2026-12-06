'use client';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { MessageCircle, RefreshCw, Plus } from 'lucide-react';
import { whatsappApi, type WhatsAppTemplate } from '@/lib/api/whatsapp';

const inputClass = 'mt-1 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-2.5 text-gray-900 dark:text-white';
const empty = { name: '', language: 'az', category: 'utility' as 'utility' | 'marketing', body: '', variables: '', examples: '', buttonText: '', destination: '' };
export default function WhatsAppTemplates({ projectId }: { projectId: number }) {
  const t = useTranslations('whatsapp');
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [connected, setConnected] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(empty);
  async function load() { const data = await whatsappApi.list(projectId); setTemplates(data.templates); setConnected(data.connected); }
  useEffect(() => { load().catch(() => setError(t('loadError'))); }, [projectId]);
  async function act(action: () => Promise<void>) { setBusy(true); setError(''); try { await action(); await load(); } catch (e: any) { setError(e.response?.data?.message || t('saveError')); } finally { setBusy(false); } }
  return <section className="mb-8 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5 text-gray-900 dark:text-white">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><MessageCircle className="h-5 w-5" />{t('templates')}</h2>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || !connected} onClick={() => act(() => whatsappApi.sync(projectId))} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm disabled:opacity-50"><RefreshCw className="h-4 w-4" />{t('sync')}</button>
        <button onClick={() => setEditing(!editing)} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white"><Plus className="h-4 w-4" />{t('create')}</button>
      </div>
    </div>
    <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">{connected ? t('connected') : t('disconnected')}</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
    {editing && <form className="mt-5 space-y-4 border-t border-gray-200 dark:border-gray-700 pt-5" onSubmit={e => { e.preventDefault(); act(async () => {
      await whatsappApi.create(projectId, { name: form.name, language: form.language, category: form.category, body: form.body,
        variables: form.variables.split(',').map(v => v.trim()).filter(Boolean), examples: form.examples.split('\n').filter(Boolean),
        button: form.buttonText && form.destination ? { text: form.buttonText, destination: form.destination } : null });
      setEditing(false); setForm(empty);
    }); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">{t('name')}<input required pattern="[a-z][a-z0-9_]*" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={inputClass} /></label>
        <label className="text-sm">{t('language')}<input required value={form.language} onChange={e => setForm({ ...form, language: e.target.value })} className={inputClass} /></label>
      </div>
      <label className="block text-sm">{t('category')}<select value={form.category} onChange={e => setForm({ ...form, category: e.target.value as 'utility' | 'marketing' })} className={inputClass}><option value="utility">{t('utility')}</option><option value="marketing">{t('marketing')}</option></select></label>
      <label className="block text-sm">{t('body')}<textarea required rows={3} maxLength={1024} value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} className={inputClass} /><span className="mt-1 block text-gray-500 dark:text-gray-400">{t('bodyHelp', { first: '{{1}}', second: '{{2}}' })}</span></label>
      <label className="block text-sm">{t('variables')}<input value={form.variables} onChange={e => setForm({ ...form, variables: e.target.value })} className={inputClass} /><span className="mt-1 block text-gray-500 dark:text-gray-400">{t('variablesHelp')}</span></label>
      <label className="block text-sm">{t('examples')}<textarea rows={2} value={form.examples} onChange={e => setForm({ ...form, examples: e.target.value })} className={inputClass} /></label>
      <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm">{t('buttonText')}<input maxLength={25} required={!!form.destination} value={form.buttonText} onChange={e => setForm({ ...form, buttonText: e.target.value })} className={inputClass} /></label><label className="text-sm">{t('destination')}<input required={!!form.buttonText} value={form.destination} onChange={e => setForm({ ...form, destination: e.target.value })} className={inputClass} /></label></div>
      <div className="flex gap-3"><button disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50">{t('saveDraft')}</button><button type="button" onClick={() => setEditing(false)} className="px-4 py-2 text-sm">{t('cancel')}</button></div>
    </form>}
    <div className="mt-4 divide-y divide-gray-200 dark:divide-gray-700">
      {templates.map(item => <article key={item.id} className="py-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="min-w-0 break-all font-medium">{item.name} <span className="text-sm text-gray-500">({item.language})</span></h3><span className="text-xs font-medium">{item.meta_status}</span></div><p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-600 dark:text-gray-400">{item.body}</p>{item.rejection_reason && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{item.rejection_reason}</p>}{['DRAFT', 'REJECTED'].includes(item.meta_status) && <button disabled={!connected || busy} onClick={() => act(() => whatsappApi.submit(projectId, item.id))} className="mt-3 rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm disabled:opacity-50">{t('submit')}</button>}</article>)}
      {!templates.length && !editing && <p className="pt-3 text-sm text-gray-500 dark:text-gray-400">{t('empty')}</p>}
    </div>
  </section>;
}
