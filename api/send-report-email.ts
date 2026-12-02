/**
 * Vercel Serverless Function for In-System Noreply Report Email Delivery
 * Sends a branded Design Asia Group HTML email template (with embedded logo)
 * and attaches the generated report as an application/pdf document.
 *
 * Supports:
 *   - SMTP via Nodemailer (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS)
 *   - Resend HTTPS API (RESEND_API_KEY)
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';

export interface ReportEmailSummary {
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  pendingApprovalTasks: number;
  notStartedTasks: number;
  completionRate: number;
  totalExpenses: number;
  totalRows: number;
}

export interface SendReportEmailPayload {
  to: string | string[];
  cc?: string | string[];
  subject: string;
  reportTitle: string;
  dateRangeLabel: string;
  generatedBy?: string;
  customMessage?: string;
  summary: ReportEmailSummary;
  pdfBase64: string;
  fileName: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const APP_BASE_URL = process.env.APP_BASE_URL || 'https://design-asia-group.vercel.app';
const LOGO_PUBLIC_URL = `${APP_BASE_URL.replace(/\/+$/, '')}/icons/design-asia-logo-light.png`;

const escapeHtml = (input: string = ''): string =>
  String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const sanitizeFileName = (name: string): string => {
  const cleaned = (name || 'DesignAsia_Report.pdf')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_');
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
};

const stripDataUriPrefix = (b64: string): string => {
  const idx = b64.indexOf('base64,');
  return idx !== -1 ? b64.slice(idx + 7) : b64;
};

const loadDesignAsiaLogoBuffer = (): { buffer: Buffer; filename: string; contentType: string } | null => {
  const candidates = [
    { rel: 'public/icons/design-asia-logo-light.png', filename: 'design-asia-logo.png', contentType: 'image/png' },
    { rel: 'public/icons/design-asia-emblem.png', filename: 'design-asia-logo.png', contentType: 'image/png' },
    { rel: 'Logo.png', filename: 'design-asia-logo.png', contentType: 'image/png' },
  ];

  for (const candidate of candidates) {
    try {
      const fullPath = path.join(process.cwd(), candidate.rel);
      if (fs.existsSync(fullPath)) {
        return {
          buffer: fs.readFileSync(fullPath),
          filename: candidate.filename,
          contentType: candidate.contentType,
        };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
};

export const buildBrandedReportEmailHtml = (
  payload: SendReportEmailPayload,
  logoSrc: string,
  noreplyEmail: string,
): string => {
  const {
    reportTitle,
    dateRangeLabel,
    generatedBy,
    customMessage,
    summary,
    fileName,
  } = payload;

  const safeTitle = escapeHtml(reportTitle || 'Design Asia Operations Report');
  const safeRange = escapeHtml(dateRangeLabel || 'Selected Period');
  const safeSender = escapeHtml(generatedBy || 'Design Asia Group TaskVision System');
  const safeFile = escapeHtml(sanitizeFileName(fileName));
  const safeMessage = customMessage?.trim()
    ? escapeHtml(customMessage.trim()).replace(/\n/g, '<br />')
    : '';
  const generatedTimestamp = new Date().toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  const completionPct = Number.isFinite(summary?.completionRate)
    ? summary.completionRate.toFixed(1)
    : '0.0';
  const totalExpensesFormatted = Number.isFinite(summary?.totalExpenses)
    ? summary.totalExpenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F1F5F9;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="640" cellspacing="0" cellpadding="0" border="0" style="max-width:640px;width:100%;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
          <!-- Top Brand Accent Strip -->
          <tr>
            <td style="height:6px;background:linear-gradient(90deg,#1C86BE 0%,#146794 60%,#34A853 100%);font-size:0;line-height:0;">&nbsp;</td>
          </tr>

          <!-- Header with Design Asia Logo -->
          <tr>
            <td style="padding:28px 32px 20px 32px;background-color:#FFFFFF;border-bottom:1px solid #E2E8F0;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" valign="middle">
                    <img src="${logoSrc}" alt="Design Asia Group" style="height:54px;max-width:220px;width:auto;display:block;border:0;" />
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:6px 12px;border-radius:999px;background-color:#E4F4FC;color:#146794;font-size:11px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;">
                      Automated Report
                    </span>
                    <div style="font-size:11px;color:#64748B;margin-top:6px;">
                      TaskVision Enterprise
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Report Banner -->
          <tr>
            <td style="padding:24px 32px;background-color:#F8FAFD;border-bottom:1px solid #E2E8F0;">
              <div style="font-size:12px;font-weight:700;color:#1C86BE;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;">
                Design Asia Group (Pvt) Ltd • Official Report Dispatch
              </div>
              <h1 style="margin:0 0 8px 0;font-size:22px;line-height:1.3;font-weight:700;color:#0F172A;">
                ${safeTitle}
              </h1>
              <p style="margin:0;font-size:13px;color:#475569;line-height:1.6;">
                <strong>Reporting Period:</strong> ${safeRange}<br />
                <strong>Dispatched By:</strong> ${safeSender} &nbsp;•&nbsp; <strong>Generated:</strong> ${escapeHtml(generatedTimestamp)}
              </p>
            </td>
          </tr>

          <!-- Optional Sender Message -->
          ${
            safeMessage
              ? `<tr>
            <td style="padding:20px 32px 0 32px;">
              <div style="padding:14px 16px;background-color:#F8FAFC;border-left:4px solid #1C86BE;border-radius:8px;font-size:13px;line-height:1.6;color:#334155;">
                <div style="font-size:11px;font-weight:700;color:#1C86BE;text-transform:uppercase;margin-bottom:4px;">Note from Sender</div>
                ${safeMessage}
              </div>
            </td>
          </tr>`
              : ''
          }

          <!-- Executive KPI Summary -->
          <tr>
            <td style="padding:24px 32px 12px 32px;">
              <div style="font-size:13px;font-weight:700;color:#0F172A;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:12px;">
                Executive Summary Snapshot
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td width="33%" style="padding:4px;">
                    <div style="background-color:#F8FAFD;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;">
                      <div style="font-size:11px;color:#64748B;font-weight:600;text-transform:uppercase;">Total Tasks</div>
                      <div style="font-size:22px;font-weight:800;color:#0F172A;margin-top:4px;">${summary?.totalTasks ?? 0}</div>
                    </div>
                  </td>
                  <td width="33%" style="padding:4px;">
                    <div style="background-color:#ECFDF5;border:1px solid #A7F3D0;border-radius:10px;padding:12px;text-align:center;">
                      <div style="font-size:11px;color:#047857;font-weight:600;text-transform:uppercase;">Completion %</div>
                      <div style="font-size:22px;font-weight:800;color:#065F46;margin-top:4px;">${completionPct}%</div>
                    </div>
                  </td>
                  <td width="33%" style="padding:4px;">
                    <div style="background-color:#EFF6FF;border:1px solid #BFDBFE;border-radius:10px;padding:12px;text-align:center;">
                      <div style="font-size:11px;color:#1D4ED8;font-weight:600;text-transform:uppercase;">Completed</div>
                      <div style="font-size:22px;font-weight:800;color:#1E40AF;margin-top:4px;">${summary?.completedTasks ?? 0}</div>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td width="33%" style="padding:4px;">
                    <div style="background-color:#FFFBEB;border:1px solid #FDE68A;border-radius:10px;padding:12px;text-align:center;">
                      <div style="font-size:11px;color:#B45309;font-weight:600;text-transform:uppercase;">In Progress</div>
                      <div style="font-size:18px;font-weight:700;color:#92400E;margin-top:4px;">${summary?.inProgressTasks ?? 0}</div>
                    </div>
                  </td>
                  <td width="33%" style="padding:4px;">
                    <div style="background-color:#EEF2FF;border:1px solid #C7D2FE;border-radius:10px;padding:12px;text-align:center;">
                      <div style="font-size:11px;color:#4338CA;font-weight:600;text-transform:uppercase;">Pending Approval</div>
                      <div style="font-size:18px;font-weight:700;color:#3730A3;margin-top:4px;">${summary?.pendingApprovalTasks ?? 0}</div>
                    </div>
                  </td>
                  <td width="33%" style="padding:4px;">
                    <div style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;">
                      <div style="font-size:11px;color:#475569;font-weight:600;text-transform:uppercase;">Expenses (LKR)</div>
                      <div style="font-size:15px;font-weight:700;color:#0F172A;margin-top:6px;">${totalExpensesFormatted}</div>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- PDF Attachment Callout -->
          <tr>
            <td style="padding:12px 32px 24px 32px;">
              <div style="background-color:#F0F9FF;border:1px solid #BAE6FD;border-radius:12px;padding:16px 18px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td width="44" valign="middle">
                      <div style="width:38px;height:38px;border-radius:8px;background-color:#DC2626;color:#FFFFFF;font-size:11px;font-weight:800;line-height:38px;text-align:center;">
                        PDF
                      </div>
                    </td>
                    <td valign="middle" style="padding-left:12px;">
                      <div style="font-size:14px;font-weight:700;color:#0F172A;">
                        ${safeFile}
                      </div>
                      <div style="font-size:12px;color:#475569;margin-top:2px;">
                        Full detailed report attached as a PDF document (${summary?.totalRows ?? summary?.totalTasks ?? 0} records). Click the attachment to open directly in PDF viewer.
                      </div>
                    </td>
                  </tr>
                </table>
              </div>
            </td>
          </tr>

          <!-- No-Reply Notice & Footer -->
          <tr>
            <td style="padding:20px 32px;background-color:#0F172A;color:#CBD5E1;text-align:center;">
              <div style="font-size:12px;font-weight:600;color:#F8FAFC;margin-bottom:6px;">
                Design Asia Group (Pvt) Ltd — TaskVision Enterprise Workspace
              </div>
              <div style="font-size:11px;color:#94A3B8;line-height:1.6;">
                This email was automatically dispatched from <strong>${escapeHtml(noreplyEmail)}</strong>.<br />
                Please do not reply directly to this automated no-reply notification.
              </div>
              <div style="font-size:11px;color:#64748B;margin-top:10px;">
                © ${new Date().getFullYear()} Design Asia Group. All rights reserved.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const verifySupabaseBearerToken = async (authHeader?: string): Promise<boolean> => {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

  // If server-side Supabase env vars aren't configured, require a non-empty Bearer token header
  if (!supabaseUrl || !supabaseKey) {
    return Boolean(authHeader && authHeader.startsWith('Bearer ') && authHeader.length > 20);
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return false;
  }

  try {
    const response = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        apikey: supabaseKey,
      },
    });
    return response.ok;
  } catch (err) {
    console.error('[send-report-email] Failed to verify Supabase auth token:', err);
    return false;
  }
};

export async function dispatchReportEmail(
  payload: SendReportEmailPayload,
  authHeader?: string,
): Promise<{ status: number; body: Record<string, any> }> {
  const isAuthed = await verifySupabaseBearerToken(authHeader);
  if (!isAuthed) {
    return {
      status: 401,
      body: { error: 'Unauthorized. Please sign in to send reports via email.' },
    };
  }

  const parseEmailList = (input?: string | string[]): string[] => {
    if (!input) return [];
    const list = Array.isArray(input)
      ? input
      : String(input)
          .split(/[,;\s]+/)
          .map((e) => e.trim())
          .filter(Boolean);
    return Array.from(new Set(list.map((e) => e.trim()).filter(Boolean)));
  };

  const uniqueRecipients = parseEmailList(payload.to);
  const toLowerSet = new Set(uniqueRecipients.map((e) => e.toLowerCase()));
  const uniqueCc = parseEmailList(payload.cc).filter((e) => !toLowerSet.has(e.toLowerCase()));

  if (uniqueRecipients.length === 0) {
    return { status: 400, body: { error: 'At least one receiver email address (To) is required.' } };
  }
  if (uniqueRecipients.length + uniqueCc.length > 15) {
    return { status: 400, body: { error: 'Maximum 15 total recipients (To + CC) allowed per email dispatch.' } };
  }

  const invalidEmail = uniqueRecipients.find((email) => !EMAIL_REGEX.test(email));
  if (invalidEmail) {
    return { status: 400, body: { error: `Invalid receiver (To) email address: ${invalidEmail}` } };
  }

  const invalidCc = uniqueCc.find((email) => !EMAIL_REGEX.test(email));
  if (invalidCc) {
    return { status: 400, body: { error: `Invalid CC email address: ${invalidCc}` } };
  }

  if (!payload.pdfBase64) {
    return { status: 400, body: { error: 'PDF report attachment data is required.' } };
  }

  const cleanPdfBase64 = stripDataUriPrefix(payload.pdfBase64);
  const pdfBuffer = Buffer.from(cleanPdfBase64, 'base64');
  if (pdfBuffer.length > 10 * 1024 * 1024) {
    return { status: 413, body: { error: 'Generated PDF exceeds maximum attachment limit (10MB).' } };
  }

  const safeFileName = sanitizeFileName(payload.fileName);
  const noreplyEmail = (process.env.NOREPLY_EMAIL || process.env.SMTP_FROM || 'noreply@designasia.biz').trim();
  const noreplyName = (process.env.NOREPLY_NAME || 'Design Asia Group (No-Reply)').trim();
  const replyToEmail = (process.env.NOREPLY_REPLY_TO || 'noreply@designasia.biz').trim();
  const fromHeader = `${noreplyName} <${noreplyEmail}>`;
  const subject = (payload.subject || payload.reportTitle || 'Design Asia Report').trim();

  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpPort = Number((process.env.SMTP_PORT || '587').trim());
  const smtpSecure = (process.env.SMTP_SECURE || '').trim() === 'true' || smtpPort === 465;
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const rawSmtpPass = (process.env.SMTP_PASS || '').trim();
  const smtpPass = smtpHost.toLowerCase().includes('gmail.com')
    ? rawSmtpPass.replace(/\s+/g, '')
    : rawSmtpPass;
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();

  // Option 1: SMTP via Nodemailer (supports CID inline Design Asia logo + PDF attachment)
  if (smtpHost && smtpUser && smtpPass) {
    const logoAsset = loadDesignAsiaLogoBuffer();
    const logoSrc = logoAsset ? 'cid:design-asia-logo' : LOGO_PUBLIC_URL;
    const html = buildBrandedReportEmailHtml(payload, logoSrc, replyToEmail);

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const attachments: SendMailOptions['attachments'] = [
      {
        filename: safeFileName,
        content: pdfBuffer,
        contentType: 'application/pdf',
        contentDisposition: 'attachment',
      },
    ];

    if (logoAsset) {
      attachments.push({
        filename: logoAsset.filename,
        content: logoAsset.buffer,
        contentType: logoAsset.contentType,
        cid: 'design-asia-logo',
        contentDisposition: 'inline',
      });
    }

    const info = await transporter.sendMail({
      from: fromHeader,
      replyTo: replyToEmail,
      to: uniqueRecipients.join(', '),
      ...(uniqueCc.length > 0 ? { cc: uniqueCc.join(', ') } : {}),
      subject,
      html,
      text: `${payload.reportTitle} (${payload.dateRangeLabel})\n\nTotal Tasks: ${payload.summary?.totalTasks ?? 0}\nCompleted: ${payload.summary?.completedTasks ?? 0}\nCompletion Rate: ${(payload.summary?.completionRate ?? 0).toFixed(1)}%\n\nPlease open the attached PDF (${safeFileName}) to view the full report.\n\nThis is an automated no-reply email from Design Asia Group.`,
      headers: {
        'Auto-Submitted': 'auto-generated',
        'X-Auto-Response-Suppress': 'All',
      },
      attachments,
    });

    return {
      status: 200,
      body: {
        success: true,
        provider: 'smtp',
        messageId: info.messageId,
        recipients: uniqueRecipients,
        cc: uniqueCc,
        from: fromHeader,
        fileName: safeFileName,
      },
    };
  }

  // Option 2: Resend HTTP API
  if (resendApiKey) {
    const html = buildBrandedReportEmailHtml(payload, LOGO_PUBLIC_URL, replyToEmail);

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader,
        reply_to: replyToEmail,
        to: uniqueRecipients,
        ...(uniqueCc.length > 0 ? { cc: uniqueCc } : {}),
        subject,
        html,
        attachments: [
          {
            filename: safeFileName,
            content: cleanPdfBase64,
            content_type: 'application/pdf',
          },
        ],
        headers: {
          'Auto-Submitted': 'auto-generated',
          'X-Auto-Response-Suppress': 'All',
        },
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        status: response.status,
        body: {
          error: (data as any)?.message || 'Failed to send email via Resend API.',
          details: data,
        },
      };
    }

    return {
      status: 200,
      body: {
        success: true,
        provider: 'resend',
        messageId: (data as any)?.id,
        recipients: uniqueRecipients,
        cc: uniqueCc,
        from: fromHeader,
        fileName: safeFileName,
      },
    };
  }

  // Neither SMTP nor Resend is configured yet
  return {
    status: 503,
    body: {
      configured: false,
      error:
        'Email delivery server is not configured yet. Please configure SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, NOREPLY_EMAIL) or RESEND_API_KEY in your environment variables.',
      requiredEnv: ['NOREPLY_EMAIL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'RESEND_API_KEY'],
    },
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const payload = req.body as SendReportEmailPayload;
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;

    const result = await dispatchReportEmail(payload, authHeader);
    return res.status(result.status).json(result.body);
  } catch (error: any) {
    console.error('[api/send-report-email] Unhandled error:', error);
    return res.status(500).json({
      error: error?.message || 'Internal error while sending report email.',
    });
  }
}
