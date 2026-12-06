import apiClient from './client';

export interface WhatsAppTemplate {
  id: number; name: string; language: string; category: 'utility' | 'marketing';
  body: string; variables: string[]; examples: string[];
  button: { text: string; destination: string } | null;
  meta_status: string; rejection_reason?: string;
}
export interface WhatsAppSettings {
  whatsapp_template_id?: number | null;
  fallback_channels?: ('sms' | 'email')[];
}
export const whatsappApi = {
  async list(project: number): Promise<{ connected: boolean; templates: WhatsAppTemplate[] }> {
    return (await apiClient.get(`/projects/${project}/whatsapp/templates`)).data.data;
  },
  async create(project: number, data: Omit<WhatsAppTemplate, 'id' | 'meta_status'>) {
    return (await apiClient.post(`/projects/${project}/whatsapp/templates`, data)).data.data;
  },
  async submit(project: number, template: number) { await apiClient.post(`/projects/${project}/whatsapp/templates/${template}/submit`); },
  async sync(project: number) { await apiClient.post(`/projects/${project}/whatsapp/templates/sync`); },
};
