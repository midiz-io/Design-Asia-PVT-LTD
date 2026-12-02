import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Mail,
  Send,
  FileText,
  Eye,
  Loader2,
  AlertTriangle,
  UserPlus,
  Users,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import {
  ReportExportPayload,
  generateReportPDFBase64,
  previewReportPDF,
} from '@/utils/reportExport';
import { sendReportEmail } from '@/utils/reportEmail';
import Alert from '@/utils/alert';

interface DirectoryUser {
  id: string;
  full_name: string;
  email: string;
  role: string;
}

interface ReportEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payload: ReportExportPayload | null;
  reportType?: string;
  directory?: DirectoryUser[];
}

export const ReportEmailDialog: React.FC<ReportEmailDialogProps> = ({
  open,
  onOpenChange,
  payload,
  reportType = 'calendar_report',
  directory = [],
}) => {
  const [recipientEmail, setRecipientEmail] = useState('');
  const [ccEmail, setCcEmail] = useState('');
  const [quickAddTarget, setQuickAddTarget] = useState<'to' | 'cc'>('to');
  const [subject, setSubject] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [showTemplatePreview, setShowTemplatePreview] = useState(true);
  const [sending, setSending] = useState(false);
  const [previewingPdf, setPreviewingPdf] = useState(false);
  const [configWarning, setConfigWarning] = useState<string | null>(null);

  useEffect(() => {
    if (open && payload) {
      setSubject(`Design Asia Group — ${payload.title}`);
      setCustomMessage('');
      setConfigWarning(null);
    }
  }, [open, payload]);

  if (!payload) return null;

  const pdfFileName = `${payload.filePrefix.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;

  const handleQuickAddRecipient = (email: string) => {
    if (!email) return;
    if (quickAddTarget === 'cc') {
      const currentList = ccEmail
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!currentList.includes(email)) {
        setCcEmail([...currentList, email].join(', '));
      }
      return;
    }

    const currentList = recipientEmail
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!currentList.includes(email)) {
      setRecipientEmail([...currentList, email].join(', '));
    }
  };

  const handlePreviewPdf = async () => {
    setPreviewingPdf(true);
    try {
      await previewReportPDF(payload);
    } catch (err) {
      console.error('Failed to preview PDF:', err);
      Alert.error('Error', 'Could not generate PDF preview');
    } finally {
      setPreviewingPdf(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientEmail.trim()) {
      Alert.error('Receiver Required', 'Please enter at least one receiver email address (To).');
      return;
    }

    setSending(true);
    setConfigWarning(null);

    try {
      const { pdfBase64, fileName } = await generateReportPDFBase64(payload);

      const result = await sendReportEmail({
        to: recipientEmail.trim(),
        cc: ccEmail.trim() || undefined,
        subject: subject.trim() || `Design Asia Group — ${payload.title}`,
        reportTitle: payload.title,
        dateRangeLabel: payload.dateRangeLabel,
        generatedBy: payload.preparedBy,
        customMessage: customMessage.trim() || undefined,
        summary: {
          totalTasks: payload.summary.totalTasks,
          completedTasks: payload.summary.completedTasks,
          inProgressTasks: payload.summary.inProgressTasks,
          pendingApprovalTasks: payload.summary.pendingApprovalTasks,
          notStartedTasks: payload.summary.notStartedTasks,
          completionRate: payload.summary.completionRate,
          totalExpenses: payload.summary.totalExpenses,
          totalRows: payload.rows.length,
        },
        pdfBase64,
        fileName,
        reportType,
      });

      if (result.success) {
        const toText = result.recipients?.join(', ') || recipientEmail.trim();
        const ccText = result.cc && result.cc.length > 0 ? ` (CC: ${result.cc.join(', ')})` : '';
        Alert.success(
          'Report Email Sent',
          `Noreply PDF report dispatched to ${toText}${ccText}.`,
        );
        setRecipientEmail('');
        setCcEmail('');
        setCustomMessage('');
        onOpenChange(false);
      } else if (result.configured === false) {
        setConfigWarning(
          result.error ||
            'Email delivery credentials (SMTP or RESEND_API_KEY) are not configured on the server yet.',
        );
      } else {
        Alert.error('Email Dispatch Failed', result.error || 'Could not send report email.');
      }
    } catch (err: any) {
      console.error('Error sending report email:', err);
      Alert.error('Error', err?.message || 'Unexpected error while sending email.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-[96vw] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg sm:text-xl">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-primary-container text-primary">
              <Mail className="h-5 w-5" />
            </span>
            Send Report via Noreply Email
          </DialogTitle>
          <DialogDescription>
            Dispatches a branded Design Asia Group no-reply email with the report attached as a PDF document.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSend} className="space-y-4 pt-1">
          {/* Receiver (To) Input */}
          <div className="space-y-2">
            <Label htmlFor="report-receiver-email" className="font-semibold">
              To (Receiver Email Address) *
            </Label>
            <Input
              id="report-receiver-email"
              type="text"
              placeholder="manager@designasia.biz, director@designasia.biz"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              onFocus={() => setQuickAddTarget('to')}
              required
            />
          </div>

          {/* Carbon Copy (CC) Input */}
          <div className="space-y-2">
            <Label htmlFor="report-cc-email" className="font-semibold flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-primary" />
              CC (Carbon Copy)
              <span className="text-xs font-normal text-muted-foreground">(Optional)</span>
            </Label>
            <Input
              id="report-cc-email"
              type="text"
              placeholder="supervisor@designasia.biz, hr@designasia.biz"
              value={ccEmail}
              onChange={(e) => setCcEmail(e.target.value)}
              onFocus={() => setQuickAddTarget('cc')}
            />
            <p className="text-[11px] text-muted-foreground">
              Separate multiple addresses with commas (max 15 total recipients across To &amp; CC). Sent as a branded{' '}
              <strong className="text-foreground">No-Reply</strong> email from Design Asia Group.
            </p>

            {directory.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground flex items-center gap-1 mr-1">
                    <UserPlus className="h-3 w-3" /> Quick add to:
                  </span>
                  <div className="inline-flex rounded-full border border-border bg-muted/50 p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setQuickAddTarget('to')}
                      className={`px-2 py-0.5 rounded-full font-semibold transition-colors ${
                        quickAddTarget === 'to'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      To
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickAddTarget('cc')}
                      className={`px-2 py-0.5 rounded-full font-semibold transition-colors ${
                        quickAddTarget === 'cc'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      CC
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {directory
                    .filter((u) => u.email)
                    .slice(0, 6)
                    .map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => handleQuickAddRecipient(u.email)}
                        className="text-[11px] px-2 py-0.5 rounded-full border border-border bg-surface-container/60 hover:bg-primary/10 hover:border-primary/40 hover:text-primary transition-colors"
                      >
                        + {u.full_name} ({u.role})
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Subject */}
          <div className="space-y-2">
            <Label htmlFor="report-email-subject" className="font-semibold">
              Email Subject *
            </Label>
            <Input
              id="report-email-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              required
            />
          </div>

          {/* Optional Note */}
          <div className="space-y-2">
            <Label htmlFor="report-email-note" className="font-semibold">
              Message Note (Optional)
            </Label>
            <Textarea
              id="report-email-note"
              rows={2}
              placeholder="Add an optional summary note to include in the email body..."
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
            />
          </div>

          {/* PDF Attachment Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-primary/25 bg-primary-container/25">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-lg bg-destructive text-destructive-foreground font-bold text-xs flex items-center justify-center shrink-0">
                PDF
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{pdfFileName}</p>
                <p className="text-xs text-muted-foreground">
                  Opens as PDF • {payload.rows.length} task record(s) • {payload.dateRangeLabel}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handlePreviewPdf}
                disabled={previewingPdf}
              >
                {previewingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Eye className="h-3.5 w-3.5 mr-1.5" />
                )}
                Open PDF
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowTemplatePreview((v) => !v)}
              >
                {showTemplatePreview ? 'Hide Template' : 'Preview Email'}
              </Button>
            </div>
          </div>

          {/* Live Branded Email Template Preview */}
          {showTemplatePreview && (
            <div className="rounded-2xl border border-border overflow-hidden bg-background shadow-sm">
              <div className="h-1.5 bg-gradient-to-r from-[#1C86BE] via-[#146794] to-[#34A853]" />
              <div className="p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-border/70">
                  <BrandLogo variant="horizontal" />
                  <Badge variant="outline" className="text-[10px] uppercase tracking-wider bg-primary-container/50 text-primary border-primary/30">
                    No-Reply Dispatch
                  </Badge>
                </div>

                {(recipientEmail.trim() || ccEmail.trim()) && (
                  <div className="text-[11px] space-y-1 p-2.5 rounded-lg bg-surface-container/50 border border-border/60">
                    {recipientEmail.trim() && (
                      <div className="truncate">
                        <span className="font-semibold text-muted-foreground mr-1.5">To:</span>
                        <span className="text-foreground">{recipientEmail.trim()}</span>
                      </div>
                    )}
                    {ccEmail.trim() && (
                      <div className="truncate">
                        <span className="font-semibold text-muted-foreground mr-1.5">CC:</span>
                        <span className="text-foreground">{ccEmail.trim()}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                    Design Asia Group (Pvt) Ltd • Official Report
                  </p>
                  <h4 className="text-base font-bold text-foreground">{payload.title}</h4>
                  <p className="text-xs text-muted-foreground">
                    Period: <span className="font-medium text-foreground">{payload.dateRangeLabel}</span> • Prepared by {payload.preparedBy}
                  </p>
                </div>

                {customMessage.trim() && (
                  <div className="p-3 rounded-lg bg-muted/60 border-l-4 border-l-primary text-xs text-foreground whitespace-pre-wrap">
                    {customMessage.trim()}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-lg bg-surface-container/60 border border-border/60">
                    <div className="text-[10px] uppercase text-muted-foreground font-semibold">Total Tasks</div>
                    <div className="text-lg font-bold text-foreground">{payload.summary.totalTasks}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                    <div className="text-[10px] uppercase text-emerald-700 dark:text-emerald-400 font-semibold">Completion</div>
                    <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                      {payload.summary.completionRate.toFixed(1)}%
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20">
                    <div className="text-[10px] uppercase text-blue-700 dark:text-blue-400 font-semibold">Completed</div>
                    <div className="text-lg font-bold text-blue-700 dark:text-blue-400">
                      {payload.summary.completedTasks}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-muted/50 text-xs text-muted-foreground">
                  <FileText className="h-4 w-4 text-destructive shrink-0" />
                  <span className="truncate">
                    Attachment: <strong className="text-foreground">{pdfFileName}</strong> (opens in PDF viewer)
                  </span>
                </div>

                <div className="text-[11px] text-center text-muted-foreground pt-2 border-t border-border/60">
                  Sent automatically via <strong className="text-foreground">noreply@designasia.biz</strong> • Please do not reply to this email.
                </div>
              </div>
            </div>
          )}

          {/* Server Configuration Guidance Banner */}
          {configWarning && (
            <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 text-xs space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Email Server Credentials Required
              </div>
              <p className="text-amber-800 dark:text-amber-200/90 leading-relaxed">{configWarning}</p>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>
              Cancel
            </Button>
            <Button type="submit" disabled={sending || !recipientEmail.trim()} className="gap-2">
              {sending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Sending PDF Email...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Send Noreply PDF Email
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ReportEmailDialog;
