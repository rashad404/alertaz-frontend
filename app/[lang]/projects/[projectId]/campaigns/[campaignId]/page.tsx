'use client';

import { useEffect, useState, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import WhatsAppHistory from '@/components/whatsapp/WhatsAppHistory';
import ChannelStats from '@/components/whatsapp/ChannelStats';
import { useParams } from 'next/navigation';
import { projectsApi, Project } from '@/lib/api/projects';
import { campaignsApi, CampaignMessage, PlannedContact, AttributeSchema, CampaignChannel } from '@/lib/api/campaigns';
import type { Campaign } from '@/lib/types/api';
import { Link } from '@/lib/navigation';
import MessageTable from '@/components/sms/MessageTable';
import { formatDateInTimezone, convertRunHoursToTimezone } from '@/lib/utils/date';
import { DEFAULT_SMS_SENDER, DEFAULT_EMAIL_SENDER } from '@/lib/config/defaults';
import { useTimezone } from '@/providers/timezone-provider';
import {
  ArrowLeft,
  Send,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  Play,
  Pause,
  Trash2,
  Pencil,
  Server,
  Users,
  MessageSquare,
  Calendar,
  RefreshCw,
  FlaskConical,
  Copy,
  Repeat,
  Filter,
  TestTube,
  Phone,
  RotateCcw,
  X,
  Smartphone,
  Mail,
  Layers,
} from 'lucide-react';

const statusIcons: Record<string, React.ReactNode> = {
  draft: <Clock className="w-5 h-5" />,
  scheduled: <Clock className="w-5 h-5" />,
  sending: <Send className="w-5 h-5 animate-pulse" />,
  completed: <CheckCircle className="w-5 h-5" />,
  cancelled: <XCircle className="w-5 h-5" />,
  failed: <AlertCircle className="w-5 h-5" />,
  active: <Play className="w-5 h-5" />,
  paused: <Clock className="w-5 h-5" />,
};

const statusColors: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-700 dark:bg-gray-700/30 dark:text-gray-400',
  scheduled: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  sending: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  completed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  cancelled: 'bg-gray-100 text-gray-700 dark:bg-gray-700/30 dark:text-gray-400',
  failed: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  active: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  paused: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
};

interface LocalMessagePreview {
  phone?: string;
  email?: string;
  message?: string;
  subject?: string;
  segments?: number;
  attributes?: Record<string, any>;
}

export default function CampaignDetailPage() {
  const t = useTranslations();
  const params = useParams();
  const lang = params.lang as string;
  const projectId = params.projectId as string;
  const campaignId = params.campaignId as string;
  const { timezone } = useTimezone();

  const [project, setProject] = useState<Project | null>(null);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [previews, setPreviews] = useState<LocalMessagePreview[]>([]);
  const [currentCount, setCurrentCount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Planned messages state (contacts that will receive SMS on next run)
  const [plannedContacts, setPlannedContacts] = useState<PlannedContact[]>([]);
  const [plannedPage, setPlannedPage] = useState(1);
  const [plannedTotalPages, setPlannedTotalPages] = useState(1);
  const [plannedTotal, setPlannedTotal] = useState(0);
  const [plannedSmsTotal, setPlannedSmsTotal] = useState(0);
  const [plannedEmailTotal, setPlannedEmailTotal] = useState(0);
  const [plannedLoading, setPlannedLoading] = useState(false);
  const [nextRunAt, setNextRunAt] = useState<string | null>(null);

  // Sent messages state (message history)
  const [messages, setMessages] = useState<CampaignMessage[]>([]);
  const [messagesPage, setMessagesPage] = useState(1);
  const [messagesTotalPages, setMessagesTotalPages] = useState(1);
  const [messagesLoading, setMessagesLoading] = useState(false);

  // Attributes for displaying condition labels
  const [attributes, setAttributes] = useState<AttributeSchema[]>([]);

  // Test send state
  const [showTestSendModal, setShowTestSendModal] = useState(false);
  const [testSendCount, setTestSendCount] = useState(5);
  const [testSendLoading, setTestSendLoading] = useState(false);
  const [testSendResults, setTestSendResults] = useState<Array<{ phone?: string; email?: string; message?: string; subject?: string; segments?: number; cost?: number; status: string; error?: string }> | null>(null);


  // Custom test send state (supports both phone and email)
  const [showCustomTestModal, setShowCustomTestModal] = useState(false);
  const [customPhone, setCustomPhone] = useState('');
  const [customEmail, setCustomEmail] = useState('');
  const [customTestLoading, setCustomTestLoading] = useState(false);
  const [customTestResult, setCustomTestResult] = useState<{
    whatsapp?: { recipient: string; content: string; status: string; error?: string };
    sms?: { phone: string; message: string; segments?: number; cost: number; status: string; error?: string; test_mode?: boolean };
    email?: { email: string; subject: string; cost: number; status: string; error?: string; test_mode?: boolean };
  } | null>(null);

  // Retry failed state
  const [retryLoading, setRetryLoading] = useState(false);

  // Helper to calculate SMS segments from message content
  const calculateSegments = (content: string | undefined | null): number => {
    if (!content) return 1;
    const hasUnicode = /[^\x00-\x7F]/.test(content);
    const charLimit = hasUnicode ? 70 : 160;
    const multipartLimit = hasUnicode ? 67 : 153;
    if (content.length <= charLimit) return 1;
    return Math.ceil(content.length / multipartLimit);
  };

  // Transform messages to ensure sender and segments are included
  const transformedMessages = useMemo(() => {
    if (!campaign) return messages;
    return messages.map(msg => ({
      ...msg,
      sender: msg.sender || (msg.type === 'sms' ? (campaign.sender || DEFAULT_SMS_SENDER) : (campaign.email_sender || DEFAULT_EMAIL_SENDER)),
      segments: msg.segments ?? (msg.type === 'sms' ? calculateSegments(msg.content) : undefined),
    }));
  }, [messages, campaign]);

  useEffect(() => {
    loadData();
  }, [projectId, campaignId]);

  // Load planned messages for draft, scheduled, active, paused campaigns
  useEffect(() => {
    if (campaign && ['draft', 'scheduled', 'active', 'paused'].includes(campaign.status)) {
      loadPlannedMessages();
    }
  }, [campaign?.id, plannedPage]);

  // Load sent message history for all campaigns
  useEffect(() => {
    if (campaign) {
      loadMessages();
    }
  }, [campaign?.id, messagesPage]);

  const loadData = async () => {
    try {
      setIsLoading(true);
      const projId = parseInt(projectId);
      const campId = parseInt(campaignId);

      // Load project first
      const projectData = await projectsApi.get(projId);
      setProject(projectData.project);

      // Load campaign and attributes in parallel
      const [campaignData, attributesData] = await Promise.all([
        campaignsApi.get(projId, campId),
        campaignsApi.getAttributes(projId).catch(() => ({ customer: [], service: [], service_types: [] })),
      ]);
      setCampaign(campaignData);
      // Load attributes based on campaign target type
      const attrs = campaignData.target_type === 'service'
        ? attributesData.service
        : attributesData.customer;
      setAttributes(attrs || []);

      // Load message previews and current count (from same API call)
      try {
        const previewData = await campaignsApi.previewMessages(projId, campId, 5);
        setPreviews(previewData.previews || []);
        // Use fresh count from preview response
        if (previewData.total_count !== undefined) {
          setCurrentCount(previewData.total_count);
        }
      } catch (err) {
        console.error('Failed to load previews:', err);
      }

    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to load campaign');
    } finally {
      setIsLoading(false);
    }
  };

  const refreshCount = async (campaignData?: Campaign) => {
    const c = campaignData || campaign;
    if (!c) return;

    try {
      setIsRefreshing(true);
      const projId = parseInt(projectId);
      // Use previewMessages which includes cooldown calculation for accurate planned count
      const data = await campaignsApi.previewMessages(projId, c.id, 1);
      setCurrentCount(data.total_count);
    } catch (err) {
      console.error('Failed to refresh count:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const loadPlannedMessages = async () => {
    if (!campaign) return;

    try {
      setPlannedLoading(true);
      const projId = parseInt(projectId);
      const data = await campaignsApi.getPlannedMessages(projId, campaign.id, plannedPage, 10);
      setPlannedContacts(data.contacts);
      setPlannedTotalPages(data.pagination.last_page);
      setPlannedTotal(data.pagination.total);
      if (data.pagination.sms_total !== undefined) {
        setPlannedSmsTotal(data.pagination.sms_total);
      }
      if (data.pagination.email_total !== undefined) {
        setPlannedEmailTotal(data.pagination.email_total);
      }
      if (data.next_run_at) {
        setNextRunAt(data.next_run_at);
      }
      // Also update currentCount to reflect planned count
      setCurrentCount(data.pagination.total);
    } catch (err) {
      console.error('Failed to load planned messages:', err);
    } finally {
      setPlannedLoading(false);
    }
  };

  const loadMessages = async () => {
    if (!campaign) return;

    try {
      setMessagesLoading(true);
      const projId = parseInt(projectId);
      const data = await campaignsApi.getCampaignMessages(projId, campaign.id, messagesPage, 10);
      setMessages(data.messages);
      setMessagesTotalPages(data.pagination.last_page);
    } catch (err) {
      console.error('Failed to load messages:', err);
    } finally {
      setMessagesLoading(false);
    }
  };

  const translateError = (errorMessage: string): string => {
    // Parse "Insufficient balance. Required: X, Available: Y" pattern
    const balanceMatch = errorMessage.match(/Insufficient balance\. Required: ([\d.]+), Available: ([\d.]+)/);
    if (balanceMatch) {
      return t('smsApi.campaigns.errors.insufficientBalance', {
        required: balanceMatch[1],
        available: balanceMatch[2]
      });
    }

    // Map other common backend errors to translation keys
    const errorMappings: Record<string, string> = {
      'Only draft campaigns can be executed': 'smsApi.campaigns.errors.campaignNotDraft',
      'No contacts match the segment filter': 'smsApi.campaigns.errors.noContacts',
      'Campaign validation failed': 'smsApi.campaigns.errors.validationFailed',
      'Campaign execution failed': 'smsApi.campaigns.errors.executionFailed',
    };

    for (const [pattern, key] of Object.entries(errorMappings)) {
      if (errorMessage.includes(pattern)) {
        return t(key);
      }
    }

    // Return original message if no translation found
    return errorMessage;
  };

  const handleExecute = async () => {
    if (!campaign) return;
    if (!confirm(t('smsApi.campaigns.confirmExecute'))) return;

    setError(null);
    setSuccessMessage(null);

    try {
      const projId = parseInt(projectId);
      const result = await campaignsApi.execute(projId, campaign.id);

      // Show appropriate success message based on test mode
      if ((result as any).global_test_mode) {
        setSuccessMessage(t('smsApi.campaigns.executionSuccess.globalTestMode'));
      } else if ((result as any).mock_mode) {
        setSuccessMessage(t('smsApi.campaigns.executionSuccess.testMode'));
      } else {
        setSuccessMessage(t('smsApi.campaigns.executionSuccess.real'));
      }

      await loadData();
    } catch (err: any) {
      const errorData = err.response?.data;
      let errorMessage = errorData?.message || 'Failed to execute campaign';

      // If there are specific errors in the array, use the first one
      if (errorData?.errors && Array.isArray(errorData.errors) && errorData.errors.length > 0) {
        errorMessage = errorData.errors[0];
      }

      setError(translateError(errorMessage));
    }
  };

  const handleDelete = async () => {
    if (!campaign) return;
    if (!confirm(t('smsApi.campaigns.confirmDelete'))) return;

    try {
      const projId = parseInt(projectId);
      await campaignsApi.delete(projId, campaign.id);
      window.location.href = `/projects/${projectId}/campaigns`;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to delete campaign');
    }
  };

  const handleCancel = async () => {
    if (!campaign) return;
    if (!confirm(t('smsApi.campaigns.confirmCancel'))) return;

    try {
      const projId = parseInt(projectId);
      await campaignsApi.cancel(projId, campaign.id);
      await loadData();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to cancel campaign');
    }
  };

  const handleDuplicate = async () => {
    if (!campaign) return;

    try {
      const projId = parseInt(projectId);
      const result = await campaignsApi.duplicate(projId, campaign.id);
      // Redirect to the new campaign
      window.location.href = `/projects/${projectId}/campaigns/${result.id}`;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to duplicate campaign');
    }
  };

  const handleActivate = async (confirmed: boolean = false) => {
    if (!campaign) return;

    // Only show basic confirmation for non-confirmed calls
    if (!confirmed && !confirm(t('smsApi.campaigns.confirmActivate'))) return;

    setError(null);
    setSuccessMessage(null);

    try {
      const projId = parseInt(projectId);
      await campaignsApi.activate(projId, campaign.id);
      setSuccessMessage(t('smsApi.campaigns.activateSuccess'));
      await loadData();
    } catch (err: any) {
      const status = err.response?.status;
      const errorData = err.response?.data;

      // Handle 412 - Confirmation required for large campaigns
      if (status === 412 && errorData?.code === 'CONFIRMATION_REQUIRED') {
        const data = errorData.data;
        const confirmMessage = t('smsApi.campaigns.confirmLargeCampaign', {
          count: data.target_count,
          cost: data.estimated_cost,
          balance: data.current_balance,
        });

        if (confirm(confirmMessage)) {
          // Retry with confirmation
          await handleActivate(true);
        }
        return;
      }

      // Handle 402 - Insufficient balance
      if (status === 402 && errorData?.code === 'INSUFFICIENT_BALANCE') {
        const data = errorData.data;
        setError(t('smsApi.campaigns.errors.insufficientBalanceDetailed', {
          required: data.estimated_cost,
          available: data.current_balance,
          shortfall: data.shortfall,
        }));
        return;
      }

      // Handle 422 - Template validation failed
      if (status === 422 && errorData?.code === 'TEMPLATE_VALIDATION_FAILED') {
        const data = errorData.data;
        const variables = data.unresolved_variables?.join(', ') || '';
        setError(t('smsApi.campaigns.errors.templateValidationFailed', { variables }));
        return;
      }

      // Generic error
      setError(err.response?.data?.message || 'Failed to activate campaign');
    }
  };

  const handlePause = async () => {
    if (!campaign) return;
    if (!confirm(t('smsApi.campaigns.confirmPause'))) return;

    setError(null);
    setSuccessMessage(null);

    try {
      const projId = parseInt(projectId);
      await campaignsApi.pause(projId, campaign.id);
      setSuccessMessage(t('smsApi.campaigns.pauseSuccess'));
      await loadData();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to pause campaign');
    }
  };

  const handleTestSend = async () => {
    if (!campaign || testSendCount < 1 || testSendCount > 100) return;

    setTestSendLoading(true);
    setTestSendResults(null);
    setError(null);

    try {
      const projId = parseInt(projectId);
      const result = await campaignsApi.testSend(projId, campaign.id, testSendCount);
      setTestSendResults(result.messages);
      setSuccessMessage(t('smsApi.campaigns.testSendSuccess', { count: result.sent }));
    } catch (err: any) {
      setError(err.response?.data?.message || 'Test send failed');
    } finally {
      setTestSendLoading(false);
    }
  };

  const handleCustomTest = async () => {
    if (!campaign) return;

    const requiresPhone = campaign.channel === 'sms' || campaign.channel === 'both' || campaign.channel === 'whatsapp';
    const requiresEmail = campaign.channel === 'email' || campaign.channel === 'both';

    // Validate based on channel
    if (requiresPhone && !requiresEmail && !customPhone) return;
    if (requiresEmail && !requiresPhone && !customEmail) return;
    if (requiresPhone && requiresEmail && !customPhone && !customEmail) return;

    setCustomTestLoading(true);
    setCustomTestResult(null);
    setError(null);

    try {
      const projId = parseInt(projectId);
      const result = await campaignsApi.testSendCustom(projId, campaign.id, {
        phone: customPhone || undefined,
        email: customEmail || undefined,
      });
      setCustomTestResult(result);
      setSuccessMessage(t('smsApi.campaigns.customTestSuccess'));
    } catch (err: any) {
      setError(err.response?.data?.message || 'Custom test failed');
    } finally {
      setCustomTestLoading(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!campaign) return;
    if (!confirm(t('smsApi.campaigns.confirmRetryFailed'))) return;

    setRetryLoading(true);
    setError(null);

    try {
      const projId = parseInt(projectId);
      const result = await campaignsApi.retryFailed(projId, campaign.id);
      setSuccessMessage(t('smsApi.campaigns.retrySuccess', { retried: result.queued, skipped: result.skipped }));
      await loadData();
      await loadMessages();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Retry failed');
    } finally {
      setRetryLoading(false);
    }
  };

  const formatDate = (dateString: string | null) => {
    return formatDateInTimezone(dateString, timezone, { includeTime: true, locale: lang });
  };

  // Helper function for dynamic target labels based on campaign target_type
  const getTargetLabel = (targetType: string | undefined, plural: boolean = true) => {
    if (targetType === 'service') {
      return plural ? t('smsApi.campaigns.services') : t('smsApi.campaigns.service');
    }
    return plural ? t('smsApi.campaigns.customers') : t('smsApi.campaigns.customer');
  };

  // Helper for no conditions message based on target_type
  const getNoConditionsMessage = (targetType: string | undefined) => {
    if (targetType === 'service') {
      return t('smsApi.campaigns.noConditionsServices');
    }
    return t('smsApi.campaigns.noConditionsCustomers');
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-indigo-50 dark:from-gray-950 dark:via-gray-900 dark:to-indigo-950 p-6">
        <div className="max-w-4xl mx-auto">
          <div className="text-center py-20">
            <div className="relative inline-flex">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 opacity-20 animate-pulse"></div>
              <div className="absolute inset-0 w-16 h-16 rounded-full border-4 border-transparent border-t-indigo-600 dark:border-t-indigo-400 animate-spin"></div>
            </div>
            <p className="mt-6 text-gray-600 dark:text-gray-400 font-medium">{t('common.loading')}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!campaign || !project) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-indigo-50 dark:from-gray-950 dark:via-gray-900 dark:to-indigo-950 p-6">
        <div className="max-w-4xl mx-auto text-center py-20">
          <div className="w-20 h-20 mx-auto mb-6 rounded-3xl bg-gradient-to-br from-red-500 to-orange-500 flex items-center justify-center">
            <AlertCircle className="w-10 h-10 text-white" />
          </div>
          <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
            {t('smsApi.campaigns.notFound') || 'Campaign not found'}
          </h3>
          <p className="text-gray-600 dark:text-gray-400 mb-8">{error}</p>
          <Link
            href={`/projects/${projectId}/campaigns`}
            className="cursor-pointer px-8 py-3 rounded-2xl font-medium text-white bg-gradient-to-r from-indigo-500 to-purple-500 hover:shadow-lg transition-all duration-300 hover:scale-105 inline-block"
          >
            {t('common.back')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-indigo-50 dark:from-gray-950 dark:via-gray-900 dark:to-indigo-950 p-6">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <Link
            href={`/projects/${projectId}/campaigns`}
            className="inline-flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors cursor-pointer mb-4"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('common.back')}
          </Link>

          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 ml-4">
            <Server className="w-4 h-4" />
            <span className="font-medium">{project.name}</span>
          </div>
        </div>

        {/* Campaign Header */}
        <div className="rounded-3xl bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border border-gray-200/50 dark:border-gray-700/50 mb-6 overflow-hidden">
          {/* Top Section - Name + Primary Action */}
          <div className="p-6 md:p-8">
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
              {/* Left - Campaign Info */}
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-3">
                  {/* Status Badge - Prominent */}
                  <span className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold ${statusColors[campaign.status]}`}>
                    {statusIcons[campaign.status]}
                    {t(`smsApi.campaigns.statuses.${campaign.status}`)}
                  </span>
                  {/* Campaign Type Badge */}
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                    campaign.type === 'automated'
                      ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                      : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                  }`}>
                    {campaign.type === 'automated' ? <RefreshCw className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                    {campaign.type === 'automated' ? 'Automated' : 'One-time'}
                  </span>
                </div>
                <h1 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white mb-4">
                  {campaign.name}
                </h1>
                {/* Info Pills */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Channel */}
                  <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm ${
                    campaign.channel === 'sms'
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/20 dark:text-indigo-400'
                      : campaign.channel === 'email'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400'
                      : 'bg-purple-50 text-purple-700 dark:bg-purple-900/20 dark:text-purple-400'
                  }`}>
                    {campaign.channel === 'sms' && <Smartphone className="w-4 h-4" />}
                    {campaign.channel === 'email' && <Mail className="w-4 h-4" />}
                    {campaign.channel === 'both' && <Layers className="w-4 h-4" />}
                    {campaign.channel === 'whatsapp' && t('whatsapp.whatsapp')}
                    {campaign.channel === 'sms' && t('smsApi.campaigns.channelSms')}
                    {campaign.channel === 'email' && t('smsApi.campaigns.channelEmail')}
                    {campaign.channel === 'both' && t('smsApi.campaigns.channelBoth')}
                  </div>
                  {/* Target Type */}
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm bg-gray-50 text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                    <Users className="w-4 h-4" />
                    {campaign.target_type === 'service'
                      ? (campaign.service_type?.label?.[lang] || campaign.service_type?.label?.en || 'Services')
                      : 'Customers'}
                  </div>
                  {/* Created Date */}
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm bg-gray-50 text-gray-500 dark:bg-gray-800 dark:text-gray-500">
                    <Calendar className="w-4 h-4" />
                    {formatDate(campaign.created_at)}
                  </div>
                </div>
              </div>

              {/* Right - Primary Action */}
              <div className="flex flex-col gap-2">
                {/* Draft campaign - Execute/Activate */}
                {campaign.status === 'draft' && (
                  campaign.type === 'automated' ? (
                    <button
                      onClick={() => handleActivate()}
                      className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold bg-gradient-to-r from-emerald-500 to-teal-500 text-white hover:shadow-lg hover:shadow-emerald-500/25 transition-all"
                    >
                      <Play className="w-5 h-5" />
                      {t('smsApi.campaigns.actions.activate')}
                    </button>
                  ) : (
                    <button
                      onClick={handleExecute}
                      className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold bg-gradient-to-r from-emerald-500 to-teal-500 text-white hover:shadow-lg hover:shadow-emerald-500/25 transition-all"
                    >
                      <Play className="w-5 h-5" />
                      {t('smsApi.campaigns.actions.execute')}
                    </button>
                  )
                )}
                {/* Active campaign - Pause */}
                {campaign.status === 'active' && campaign.type === 'automated' && (
                  <button
                    onClick={handlePause}
                    className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold bg-amber-500 text-white hover:bg-amber-600 transition-all"
                  >
                    <Pause className="w-5 h-5" />
                    {t('smsApi.campaigns.actions.pause')}
                  </button>
                )}
                {/* Paused campaign - Activate */}
                {campaign.status === 'paused' && campaign.type === 'automated' && (
                  <button
                    onClick={() => handleActivate()}
                    className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold bg-gradient-to-r from-emerald-500 to-teal-500 text-white hover:shadow-lg hover:shadow-emerald-500/25 transition-all"
                  >
                    <Play className="w-5 h-5" />
                    {t('smsApi.campaigns.actions.activate')}
                  </button>
                )}
                {/* Sending/Scheduled - Cancel */}
                {(campaign.status === 'scheduled' || campaign.status === 'sending') && (
                  <button
                    onClick={handleCancel}
                    className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold bg-amber-500 text-white hover:bg-amber-600 transition-all"
                  >
                    <XCircle className="w-5 h-5" />
                    {t('smsApi.campaigns.actions.cancel')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Section - Action Bar */}
          <div className="px-6 md:px-8 py-4 bg-gray-50/50 dark:bg-gray-800/30 border-t border-gray-200/50 dark:border-gray-700/50">
            <div className="flex flex-wrap items-center gap-2">
              {/* Edit - for draft/paused */}
              {['draft', 'paused'].includes(campaign.status) && (
                <Link
                  href={`/projects/${projectId}/campaigns/${campaignId}/edit`}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-all text-sm"
                >
                  <Pencil className="w-4 h-4" />
                  {t('smsApi.campaigns.actions.edit')}
                </Link>
              )}

              {/* Divider */}
              {['draft', 'paused'].includes(campaign.status) && (
                <div className="w-px h-6 bg-gray-200 dark:bg-gray-700 mx-1" />
              )}

              {/* Test Send */}
              <button
                onClick={() => setShowTestSendModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-purple-700 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-all text-sm"
              >
                <TestTube className="w-4 h-4" />
                {t('smsApi.campaigns.actions.testSend')}
              </button>

              {/* Custom Test */}
              <button
                onClick={() => setShowCustomTestModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-all text-sm"
              >
                {campaign.channel === 'email' ? <Mail className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                {t('smsApi.campaigns.actions.testCustom')}
              </button>

              {/* Retry Failed */}
              {campaign.failed_count > 0 && ['completed', 'failed', 'active', 'paused'].includes(campaign.status) && (
                <button
                  onClick={handleRetryFailed}
                  disabled={retryLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-all text-sm disabled:opacity-50"
                >
                  <RotateCcw className={`w-4 h-4 ${retryLoading ? 'animate-spin' : ''}`} />
                  {t('smsApi.campaigns.actions.retryFailed')} ({campaign.failed_count})
                </button>
              )}

              {/* Spacer */}
              <div className="flex-1" />

              {/* Duplicate */}
              <button
                onClick={handleDuplicate}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-all text-sm"
              >
                <Copy className="w-4 h-4" />
                {t('smsApi.campaigns.actions.duplicate')}
              </button>

              {/* Delete */}
              {!['active', 'sending'].includes(campaign.status) && (
                <button
                  onClick={handleDelete}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all text-sm"
                >
                  <Trash2 className="w-4 h-4" />
                  {t('smsApi.campaigns.actions.delete')}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Test Mode Warning */}
        {campaign.is_test && (
          <div className="mb-6 rounded-2xl p-4 bg-amber-50/80 dark:bg-amber-900/20 border border-amber-200/30 dark:border-amber-800/30">
            <div className="flex items-center gap-3">
              <FlaskConical className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="font-medium text-amber-800 dark:text-amber-200">
                  {t('smsApi.campaigns.testModeEnabled')}
                </p>
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  {t('smsApi.campaigns.testModeWarning')}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Success Message */}
        {successMessage && (
          <div className="mb-6 rounded-2xl p-4 bg-emerald-50/80 dark:bg-emerald-900/20 border border-emerald-200/30 dark:border-emerald-800/30">
            <div className="flex items-center gap-3">
              <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <p className="text-emerald-800 dark:text-emerald-200">{successMessage}</p>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mb-6 rounded-2xl p-4 bg-red-50/80 dark:bg-red-900/20 border border-red-200/30 dark:border-red-800/30">
            <p className="text-red-800 dark:text-red-200">{error}</p>
          </div>
        )}

        {/* Current Count Warning (for drafts) */}
        {campaign.status === 'draft' && currentCount !== null && currentCount !== campaign.target_count && (
          <div className="mb-6 rounded-2xl p-4 bg-amber-50/80 dark:bg-amber-900/20 border border-amber-200/30 dark:border-amber-800/30">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                  {t('smsApi.campaigns.countChanged')}
                </p>
                <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
                  {t('smsApi.campaigns.countChangedDesc', {
                    original: campaign.target_count,
                    current: currentCount
                  })}
                </p>
              </div>
            </div>
          </div>
        )}

        <ChannelStats stats={campaign.channel_stats} />

        {/* Campaign Details */}
        <div className="rounded-3xl p-6 bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border border-gray-200/50 dark:border-gray-700/50 mb-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <MessageSquare className="w-5 h-5" />
            {t('smsApi.campaigns.details')}
          </h2>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              {/* Sender - only for SMS/Both channels */}
              {(campaign.channel === 'sms' || campaign.channel === 'both' || campaign.channel === 'whatsapp') && campaign.sender && (
                <div>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{t('smsApi.campaigns.sender')}</p>
                  <p className="text-gray-900 dark:text-white font-medium">{campaign.sender}</p>
                </div>
              )}
              {campaign.scheduled_at && (
                <div>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{t('smsApi.campaigns.scheduledAt')}</p>
                  <p className="text-gray-900 dark:text-white font-medium flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    {formatDate(campaign.scheduled_at)}
                  </p>
                </div>
              )}
              {campaign.type === 'automated' && (
                <div>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{t('smsApi.campaigns.runHours')}</p>
                  <p className="text-gray-900 dark:text-white font-medium flex items-center gap-2">
                    <Clock className="w-4 h-4" />
                    {(() => {
                      const converted = convertRunHoursToTimezone(campaign.run_start_hour, campaign.run_end_hour, timezone);
                      return converted ? converted.formatted : t('smsApi.campaigns.runAllDay');
                    })()}
                  </p>
                </div>
              )}
            </div>

            {/* SMS Message Template - only for SMS/Both channels */}
            {(campaign.channel === 'sms' || campaign.channel === 'both' || campaign.channel === 'whatsapp') && campaign.message_template && (
              <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-900/10 border border-indigo-200 dark:border-indigo-800/30">
                <div className="flex items-center gap-2 mb-2">
                  <Smartphone className="w-4 h-4 text-indigo-500" />
                  <p className="text-sm font-medium text-indigo-700 dark:text-indigo-300">{t('smsApi.campaigns.messageTemplate')}</p>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-gray-800 font-mono text-sm whitespace-pre-wrap">
                  {campaign.message_template}
                </div>
              </div>
            )}

            {/* Email Templates - only for Email/Both channels */}
            {(campaign.channel === 'email' || campaign.channel === 'both') && (
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-200 dark:border-emerald-800/30">
                <div className="flex items-center gap-2 mb-3">
                  <Mail className="w-4 h-4 text-emerald-500" />
                  <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">{t('smsApi.campaigns.channelEmail')}</p>
                </div>
                <div className="space-y-3">
                  <div className="p-3 rounded-lg bg-white dark:bg-gray-800">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('smsApi.campaigns.emailSubject')}</p>
                    <p className="text-gray-900 dark:text-white font-medium">{campaign.email_subject_template || campaign.email_subject || '-'}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-white dark:bg-gray-800">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('smsApi.campaigns.emailBody')}</p>
                    <p className="text-gray-900 dark:text-white whitespace-pre-wrap text-sm">{campaign.email_body_template || campaign.email_body || '-'}</p>
                  </div>
                </div>
              </div>
            )}

            {/* Segment Filter Conditions */}
            <div>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-2 flex items-center gap-2">
                <Filter className="w-4 h-4" />
                {t('smsApi.campaigns.segmentConditions')}
              </p>
              <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800">
                {campaign.segment_filter?.conditions?.length > 0 ? (
                  <div className="space-y-2">
                    {campaign.segment_filter.conditions.map((condition: any, index: number) => {
                      const attr = attributes.find(a => a.key === condition.field);
                      const label = attr?.label || condition.field;
                      return (
                        <div key={index} className="flex items-center gap-2 text-sm">
                          {index > 0 && (
                            <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-medium">
                              {campaign.segment_filter.logic}
                            </span>
                          )}
                          <span className="font-medium text-gray-900 dark:text-white">{label}</span>
                          <span className="text-gray-500 dark:text-gray-400">{t(`smsApi.segments.operators.${condition.operator}`)}</span>
                          {condition.value !== undefined && condition.value !== null && condition.value !== '' && (
                            <span className="px-2 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200">
                              {typeof condition.value === 'object' ? JSON.stringify(condition.value) : String(condition.value)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-gray-500 dark:text-gray-400">{getNoConditionsMessage(campaign.target_type)}</p>
                )}
              </div>
            </div>

            {/* Current Target Count with List */}
            {campaign.status === 'draft' && (
              <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200/30 dark:border-indigo-800/30">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <Users className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <p className="text-sm text-indigo-700 dark:text-indigo-300">
                        {campaign.target_type === 'service'
                          ? t('smsApi.campaigns.currentTargeted', {
                              type: campaign.service_type?.label?.[lang] || campaign.service_type?.label?.en || t('smsApi.campaigns.services')
                            })
                          : t('smsApi.campaigns.currentTargetCustomers')}
                      </p>
                      <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
                        {currentCount !== null ? currentCount : campaign.target_count}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => refreshCount()}
                    disabled={isRefreshing}
                    className="cursor-pointer flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-200 dark:hover:bg-indigo-900/50 transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                    {t('smsApi.campaigns.refreshCount')}
                  </button>
                </div>

                {/* Targeted Records List */}
                {plannedContacts.length > 0 && (
                  <div className="border-t border-indigo-200/50 dark:border-indigo-700/50 pt-4">
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {plannedContacts.map((contact, index) => {
                        const displayName = contact.name || contact.attributes?.name || contact.phone || contact.email || `#${contact.id}`;
                        const serviceTypeKey = campaign.service_type?.key || 'hosting';
                        const searchUrl = `/projects/${projectId}/services/${serviceTypeKey}?search=${encodeURIComponent(displayName)}`;

                        // Format expiry date - handle DD.MM.YYYY format
                        let expiryDisplay = '';
                        const expiryRaw = contact.attributes?.expiry_at || contact.attributes?.expiry_date;
                        if (expiryRaw) {
                          // Check if it's DD.MM.YYYY format
                          if (typeof expiryRaw === 'string' && expiryRaw.match(/^\d{2}\.\d{2}\.\d{4}$/)) {
                            expiryDisplay = expiryRaw; // Already formatted
                          } else {
                            const expiryDate = new Date(expiryRaw);
                            if (!isNaN(expiryDate.getTime())) {
                              expiryDisplay = expiryDate.toLocaleDateString();
                            }
                          }
                        }

                        return (
                          <div
                            key={contact.id || index}
                            className="flex items-center justify-between p-3 rounded-lg bg-white/50 dark:bg-gray-800/50"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400 text-sm font-medium">
                                {index + 1}
                              </div>
                              <div>
                                <Link
                                  href={searchUrl}
                                  className="text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                  {displayName}
                                </Link>
                                {contact.phone && (
                                  <p className="text-xs text-gray-500 dark:text-gray-400">{contact.phone}</p>
                                )}
                              </div>
                            </div>
                            {expiryDisplay && (
                              <span className="text-xs text-gray-500 dark:text-gray-400">
                                {t('smsApi.campaigns.expiresAt')}: {expiryDisplay}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {plannedTotalPages > 1 && (
                      <div className="flex items-center justify-center gap-2 mt-3 pt-3 border-t border-indigo-200/50 dark:border-indigo-700/50">
                        <button
                          onClick={() => setPlannedPage(p => Math.max(1, p - 1))}
                          disabled={plannedPage === 1}
                          className="px-3 py-1 text-xs rounded-lg bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 disabled:opacity-50"
                        >
                          {t('common.previous')}
                        </button>
                        <span className="text-xs text-indigo-600 dark:text-indigo-400">
                          {plannedPage} / {plannedTotalPages}
                        </span>
                        <button
                          onClick={() => setPlannedPage(p => Math.min(plannedTotalPages, p + 1))}
                          disabled={plannedPage === plannedTotalPages}
                          className="px-3 py-1 text-xs rounded-lg bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 disabled:opacity-50"
                        >
                          {t('common.next')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Automated Campaign Info */}
        {campaign.type === 'automated' && (
          <div className="rounded-3xl p-6 bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border border-gray-200/50 dark:border-gray-700/50 mb-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
              <Repeat className="w-5 h-5" />
              {t('smsApi.campaigns.automatedSettings')}
            </h2>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-900/20">
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('smsApi.campaigns.checkInterval')}</p>
                <p className="text-lg font-semibold text-gray-900 dark:text-white">
                  {campaign.check_interval_minutes} {t('smsApi.campaigns.minutes')}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20">
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('smsApi.campaigns.cooldownDays')}</p>
                <p className="text-lg font-semibold text-gray-900 dark:text-white">
                  {campaign.cooldown_days || 30} {t('smsApi.campaigns.days')}
                </p>
              </div>

              {campaign.next_run_at && (
                <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-900/20">
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('smsApi.campaigns.nextRun')}</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">
                    {formatDate(campaign.next_run_at)}
                  </p>
                </div>
              )}

              {campaign.last_run_at && (
                <div className="p-4 rounded-xl bg-green-50 dark:bg-green-900/20">
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('smsApi.campaigns.lastRun')}</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">
                    {formatDate(campaign.last_run_at)}
                  </p>
                </div>
              )}

              {campaign.ends_at && (
                <div className="p-4 rounded-xl bg-red-50 dark:bg-red-900/20">
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('smsApi.campaigns.endsAt')}</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">
                    {formatDate(campaign.ends_at)}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Planned Messages (for draft, scheduled, active, paused - contacts that will receive messages) */}
        {['draft', 'scheduled', 'active', 'paused'].includes(campaign.status) && (
          <div className="mb-6">
            {campaign.channel === 'whatsapp' ? <WhatsAppHistory planned messages={plannedContacts.map(contact => ({ id: contact.id, type: 'whatsapp' as const, recipient: contact.phone || '', content: contact.rendered_message || contact.message, status: 'planned', cost: 0, is_test: false, created_at: '' }))} loading={plannedLoading} page={plannedPage} totalPages={plannedTotalPages} onPageChange={setPlannedPage} /> : <MessageTable
              messages={plannedContacts}
              channel={campaign.channel as CampaignChannel}
              isLoading={plannedLoading}
              page={plannedPage}
              totalPages={plannedTotalPages}
              total={plannedTotal}
              smsCount={plannedSmsTotal}
              emailCount={plannedEmailTotal}
              onPageChange={setPlannedPage}
              formatDate={formatDate}
              nextRunAt={nextRunAt}
              emailSender={campaign.email_sender || DEFAULT_EMAIL_SENDER}
              smsSender={campaign.sender || DEFAULT_SMS_SENDER}
              mode="planned"
              emptyMessage={t('smsApi.campaigns.noPlannedContacts')}
            />}
          </div>
        )}

        {/* Sent Messages History (for all campaigns) */}
        {campaign.channel === 'whatsapp' ? <WhatsAppHistory messages={messages} loading={messagesLoading} page={messagesPage} totalPages={messagesTotalPages} onPageChange={setMessagesPage} /> : <MessageTable
          messages={transformedMessages}
          channel={campaign.channel as CampaignChannel}
          isLoading={messagesLoading}
          page={messagesPage}
          totalPages={messagesTotalPages}
          smsCount={campaign.sent_count}
          emailCount={campaign.email_sent_count || 0}
          onPageChange={setMessagesPage}
          formatDate={formatDate}
          emailSender={campaign.email_sender || DEFAULT_EMAIL_SENDER}
          smsSender={campaign.sender || DEFAULT_SMS_SENDER}
          mode="sent"
        />}

        {/* Test Send Modal */}
        {showTestSendModal && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white dark:bg-gray-900 rounded-2xl p-6 max-w-lg w-full max-h-[80vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                  <TestTube className="w-5 h-5" />
                  {t('smsApi.campaigns.testSendTitle')}
                </h3>
                <button
                  onClick={() => {
                    setShowTestSendModal(false);
                    setTestSendResults(null);
                  }}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                {t('smsApi.campaigns.testSendDescription')}
              </p>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('smsApi.campaigns.testSendCount')}
                </label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={testSendCount}
                  onChange={(e) => setTestSendCount(Math.min(100, Math.max(1, parseInt(e.target.value) || 1)))}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {t('smsApi.campaigns.testSendCountHint')}
                </p>
              </div>

              {testSendResults && (
                <div className="mb-4 p-4 rounded-lg bg-gray-50 dark:bg-gray-800 max-h-60 overflow-y-auto">
                  <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    {t('smsApi.campaigns.testSendResults')}
                  </h4>
                  <div className="space-y-2">
                    {testSendResults.map((result, index) => (
                      <div key={index} className="text-sm p-2 rounded bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-medium">{result.phone}</span>
                          <span className={`text-xs px-2 py-0.5 rounded ${
                            result.status === 'sent' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                          }`}>
                            {result.status}
                          </span>
                        </div>
                        {result.error && (
                          <p className="text-xs text-red-600 dark:text-red-400">{result.error}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowTestSendModal(false);
                    setTestSendResults(null);
                  }}
                  className="flex-1 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                >
                  {t('common.close')}
                </button>
                <button
                  onClick={handleTestSend}
                  disabled={testSendLoading}
                  className="flex-1 px-4 py-2 rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {testSendLoading ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  {t('smsApi.campaigns.sendTest')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Custom Test Modal (Phone/Email based on channel) */}
        {showCustomTestModal && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="bg-white dark:bg-gray-900 rounded-2xl p-6 max-w-lg w-full">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                  {campaign.channel === 'email' ? <Mail className="w-5 h-5" /> : campaign.channel === 'both' ? <Layers className="w-5 h-5" /> : <Phone className="w-5 h-5" />}
                  {t('smsApi.campaigns.customTestTitle')}
                </h3>
                <button
                  onClick={() => {
                    setShowCustomTestModal(false);
                    setCustomTestResult(null);
                    setCustomPhone('');
                    setCustomEmail('');
                  }}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                {t('smsApi.campaigns.customTestDescription')}
              </p>

              {/* Phone input - show for SMS and Both channels */}
              {(campaign.channel === 'sms' || campaign.channel === 'both' || campaign.channel === 'whatsapp') && (
                <div className="mb-4">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <Phone className="w-4 h-4 inline mr-1" />
                    {t('smsApi.phone')}
                  </label>
                  <input
                    type="tel"
                    value={customPhone}
                    onChange={(e) => setCustomPhone(e.target.value)}
                    placeholder="994501234567"
                    className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                  />
                </div>
              )}

              {/* Email input - show for Email and Both channels */}
              {(campaign.channel === 'email' || campaign.channel === 'both') && (
                <div className="mb-4">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    <Mail className="w-4 h-4 inline mr-1" />
                    {t('smsApi.email')}
                  </label>
                  <input
                    type="email"
                    value={customEmail}
                    onChange={(e) => setCustomEmail(e.target.value)}
                    placeholder="test@example.com"
                    className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                  />
                </div>
              )}

              {customTestResult?.whatsapp && <div className="my-4 rounded-lg border border-gray-200 dark:border-gray-700 p-4 text-sm text-gray-900 dark:text-white"><p className="font-medium">{t('whatsapp.whatsapp')} - {customTestResult.whatsapp.status}</p><p className="mt-2 whitespace-pre-wrap">{customTestResult.whatsapp.content}</p>{customTestResult.whatsapp.error && <p role="alert">{customTestResult.whatsapp.error}</p>}</div>}
              {/* SMS Result */}
              {customTestResult?.sms && (
                <div className={`mb-4 p-4 rounded-lg ${
                  customTestResult.sms.status === 'sent' ? 'bg-green-50 dark:bg-green-900/20' : 'bg-red-50 dark:bg-red-900/20'
                }`}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-medium text-gray-900 dark:text-white flex items-center gap-1">
                      <Phone className="w-4 h-4" />
                      {customTestResult.sms.phone}
                    </span>
                    <div className="flex items-center gap-2">
                      {customTestResult.sms.test_mode && (
                        <span className="text-xs px-2 py-0.5 rounded bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400">
                          {t('smsApi.campaigns.serverTestMode')}
                        </span>
                      )}
                      <span className={`text-xs px-2 py-0.5 rounded ${
                        customTestResult.sms.status === 'sent' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                      }`}>
                        {customTestResult.sms.status}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-gray-700 dark:text-gray-300 mb-2">{customTestResult.sms.message}</p>
                  {customTestResult.sms.test_mode && (
                    <p className="text-xs text-yellow-600 dark:text-yellow-400 mb-2">{t('smsApi.campaigns.serverTestModeNotice')}</p>
                  )}
                  {customTestResult.sms.error && (
                    <p className="text-xs text-red-600 dark:text-red-400">{customTestResult.sms.error}</p>
                  )}
                </div>
              )}

              {/* Email Result */}
              {customTestResult?.email && (
                <div className={`mb-4 p-4 rounded-lg ${
                  customTestResult.email.status === 'sent' ? 'bg-green-50 dark:bg-green-900/20' : 'bg-red-50 dark:bg-red-900/20'
                }`}>
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-medium text-gray-900 dark:text-white flex items-center gap-1">
                      <Mail className="w-4 h-4" />
                      {t('smsApi.campaigns.emailPreview')}
                    </span>
                    <div className="flex items-center gap-2">
                      {customTestResult.email.test_mode && (
                        <span className="text-xs px-2 py-0.5 rounded bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400">
                          {t('smsApi.campaigns.serverTestMode')}
                        </span>
                      )}
                      <span className={`text-xs px-2 py-0.5 rounded ${
                        customTestResult.email.status === 'sent' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                      }`}>
                        {customTestResult.email.status}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1 mb-3 text-sm">
                    <div className="flex">
                      <span className="text-gray-500 dark:text-gray-400 w-12">{t('smsApi.campaigns.emailFrom')}:</span>
                      <span className="text-gray-900 dark:text-white">{campaign?.email_sender || 'noreply@alert.az'}</span>
                    </div>
                    <div className="flex">
                      <span className="text-gray-500 dark:text-gray-400 w-12">{t('smsApi.campaigns.emailTo')}:</span>
                      <span className="text-gray-900 dark:text-white">{customTestResult.email.email}</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-white/50 dark:bg-gray-800/50">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('smsApi.campaigns.emailSubject')}:</p>
                    <p className="text-sm font-medium text-gray-900 dark:text-white">{customTestResult.email.subject}</p>
                  </div>
                  {customTestResult.email.test_mode && (
                    <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-2">{t('smsApi.campaigns.serverTestModeNotice')}</p>
                  )}
                  {customTestResult.email.error && (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">{customTestResult.email.error}</p>
                  )}
                </div>
              )}

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowCustomTestModal(false);
                    setCustomTestResult(null);
                    setCustomPhone('');
                    setCustomEmail('');
                  }}
                  className="flex-1 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                >
                  {t('common.close')}
                </button>
                <button
                  onClick={handleCustomTest}
                  disabled={customTestLoading || (
                    (campaign.channel === 'sms' && !customPhone) ||
                    (campaign.channel === 'email' && !customEmail) ||
                    (campaign.channel === 'both' && !customPhone && !customEmail)
                  )}
                  className="flex-1 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {customTestLoading ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  {t('smsApi.campaigns.sendTest')}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
