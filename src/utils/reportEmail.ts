import { supabase } from '@/integrations/supabase/client';

export interface ReportEmailSummaryPayload {
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  pendingApprovalTasks: number;
  notStartedTasks: number;
  completionRate: number;
  totalExpenses: number;
  totalRows: number;
}

export interface SendReportEmailRequest {
  to: string;
  cc?: string;
  subject: string;
  reportTitle: string;
  dateRangeLabel: string;
  generatedBy: string;
  customMessage?: string;
  summary: ReportEmailSummaryPayload;
  pdfBase64: string;
  fileName: string;
  reportType?: string;
}

export interface SendReportEmailResponse {
  success: boolean;
  configured?: boolean;
  provider?: string;
  messageId?: string;
  recipients?: string[];
  cc?: string[];
  from?: string;
  fileName?: string;
  error?: string;
}

const REPORT_EMAIL_ENDPOINT = '/api/send-report-email';

export const sendReportEmail = async (
  request: SendReportEmailRequest,
): Promise<SendReportEmailResponse> => {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (session?.access_token) {
    headers.Authorization = `Bearer ${session.access_token}`;
  }

  const response = await fetch(REPORT_EMAIL_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify(request),
  });

  const data: SendReportEmailResponse = await response.json().catch(() => ({
    success: false,
    error: `Unexpected server response (${response.status})`,
  }));

  // Log email dispatch attempt to Supabase audit table (best-effort)
  if (session?.user?.id) {
    try {
      const loggedRecipients = request.cc?.trim()
        ? `${request.to} | CC: ${request.cc.trim()}`
        : request.to;
      await supabase.from('report_email_logs').insert({
        sent_by: session.user.id,
        recipient_email: loggedRecipients,
        subject: request.subject,
        report_type: request.reportType || 'calendar_report',
        date_range_label: request.dateRangeLabel,
        file_name: request.fileName,
        status: response.ok && data.success ? 'sent' : 'failed',
        error_message: response.ok && data.success ? null : data.error || 'Dispatch failed',
      });
    } catch {
      // Ignore audit log failure if migration hasn't been applied yet
    }
  }

  if (!response.ok) {
    return {
      success: false,
      configured: data.configured,
      error: data.error || `Failed to send email (${response.status})`,
    };
  }

  return data;
};
