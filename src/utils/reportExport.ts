import { format } from 'date-fns';
import {
  AnalyticsData,
  DailyReportSummary,
  EmployeeReportSummary,
  ReportExpenseRow,
  ReportTaskRow,
} from '@/hooks/useReports';
import { LOGO_BASE64 } from '@/utils/logo';

export interface ReportExportPayload {
  title: string;
  dateRangeLabel: string;
  filePrefix: string;
  preparedBy: string;
  rows: ReportTaskRow[];
  expenses: ReportExpenseRow[];
  summary: {
    totalTasks: number;
    completedTasks: number;
    inProgressTasks: number;
    pendingApprovalTasks: number;
    notStartedTasks: number;
    overdueTasks: number;
    completionRate: number;
    avgProgressPercentage: number;
    totalExpenses: number;
    approvedExpenses: number;
  };
  employeeSummaries?: EmployeeReportSummary[];
  inventory?: AnalyticsData['inventory'];
}

let cachedLogoDataUrl: string | null = null;

const getDesignAsiaLogoDataUrl = async (): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' }> => {
  if (cachedLogoDataUrl) {
    return { dataUrl: cachedLogoDataUrl, format: 'PNG' };
  }

  try {
    const res = await fetch('/icons/design-asia-logo-light.png');
    if (res.ok) {
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      if (dataUrl.startsWith('data:image/png')) {
        cachedLogoDataUrl = dataUrl;
        return { dataUrl, format: 'PNG' };
      }
    }
  } catch {
    // Fallback to embedded JPEG logo
  }

  return { dataUrl: LOGO_BASE64, format: 'JPEG' };
};

const safeFileSlug = (input: string): string =>
  input
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'DesignAsia_Report';

export const buildPayloadFromDailySummary = (
  day: DailyReportSummary,
  preparedBy: string,
): ReportExportPayload => {
  const completionRate =
    day.uniqueTaskCount > 0 ? (day.completedCount / day.uniqueTaskCount) * 100 : 0;

  // Build per-employee breakdown for that day
  const empMap = new Map<string, EmployeeReportSummary & { pctSum: number }>();
  day.rows.forEach((row) => {
    if (!row.userId) return;
    const prev = empMap.get(row.userId);
    if (!prev) {
      empMap.set(row.userId, {
        userId: row.userId,
        name: row.name,
        email: row.email,
        role: row.role,
        department: row.department,
        superiorName: row.superiorName,
        totalTasks: 1,
        completedTasks: row.rawStatus === 'completed' ? 1 : 0,
        inProgressTasks: row.rawStatus === 'in_progress' ? 1 : 0,
        pendingApprovalTasks: row.rawStatus === 'pending_approval' ? 1 : 0,
        avgCompletionPercentage: row.completionPercentage,
        pctSum: row.completionPercentage,
      });
    } else {
      prev.totalTasks += 1;
      if (row.rawStatus === 'completed') prev.completedTasks += 1;
      if (row.rawStatus === 'in_progress') prev.inProgressTasks += 1;
      if (row.rawStatus === 'pending_approval') prev.pendingApprovalTasks += 1;
      prev.pctSum += row.completionPercentage;
      prev.avgCompletionPercentage = prev.pctSum / prev.totalTasks;
    }
  });

  return {
    title: `Daily Overall Summary Report — ${day.dateLabel}`,
    dateRangeLabel: day.dateLabel,
    filePrefix: `DesignAsia_DailyReport_${day.dateKey}`,
    preparedBy,
    rows: day.rows,
    expenses: day.expenses,
    summary: {
      totalTasks: day.uniqueTaskCount,
      completedTasks: day.completedCount,
      inProgressTasks: day.inProgressCount,
      pendingApprovalTasks: day.pendingApprovalCount,
      notStartedTasks: day.notStartedCount,
      overdueTasks: day.overdueCount,
      completionRate,
      avgProgressPercentage: day.avgCompletionPercentage,
      totalExpenses: day.totalExpenseAmount,
      approvedExpenses: day.approvedExpenseAmount,
    },
    employeeSummaries: Array.from(empMap.values()).map(({ pctSum: _s, ...rest }) => rest),
  };
};

/**
 * Core jsPDF document builder (shared between PDF download, preview, and email attachment)
 */
const createBrandedReportPdfDoc = async (payload: ReportExportPayload) => {
  const [{ jsPDF }, { default: autoTable }, logo] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    getDesignAsiaLogoDataUrl(),
  ]);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Top Design Asia Cerulean Accent Ribbon
  doc.setFillColor(28, 134, 190); // #1C86BE
  doc.rect(0, 0, pageWidth, 4, 'F');

  // Header Background Strip
  doc.setFillColor(248, 250, 253);
  doc.rect(0, 4, pageWidth, 30, 'F');

  // Logo on top-left
  try {
    doc.addImage(logo.dataUrl, logo.format, 14, 9, 44, 18, undefined, 'FAST');
  } catch (err) {
    console.warn('Logo render warning in PDF:', err);
  }

  // Title & Metadata on right / center-left
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('DESIGN ASIA GROUP — OPERATIONS & TASK REPORT', 64, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(payload.title, 64, 21.5);

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Period: ${payload.dateRangeLabel}   |   Prepared By: ${payload.preparedBy}   |   Generated: ${format(new Date(), 'dd MMM yyyy HH:mm')}`,
    64,
    28,
  );

  // Divider
  doc.setDrawColor(218, 220, 224);
  doc.setLineWidth(0.3);
  doc.line(14, 34, pageWidth - 14, 34);

  // Executive KPI Summary Cards (5 boxes across landscape width)
  const kpis = [
    {
      label: 'TOTAL TASKS',
      value: String(payload.summary.totalTasks),
      sub: `${payload.rows.length} assignee record(s)`,
      bg: [238, 243, 250] as [number, number, number],
      accent: [28, 134, 190] as [number, number, number],
    },
    {
      label: 'COMPLETED',
      value: String(payload.summary.completedTasks),
      sub: `${payload.summary.completionRate.toFixed(1)}% completion rate`,
      bg: [230, 244, 234] as [number, number, number],
      accent: [30, 142, 62] as [number, number, number],
    },
    {
      label: 'AVG PROGRESS',
      value: `${payload.summary.avgProgressPercentage.toFixed(1)}%`,
      sub: 'Across all task statuses',
      bg: [228, 244, 252] as [number, number, number],
      accent: [20, 103, 148] as [number, number, number],
    },
    {
      label: 'IN PROGRESS / REVIEW',
      value: `${payload.summary.inProgressTasks} / ${payload.summary.pendingApprovalTasks}`,
      sub: `${payload.summary.overdueTasks} overdue`,
      bg: [254, 247, 224] as [number, number, number],
      accent: [180, 83, 9] as [number, number, number],
    },
    {
      label: 'TOTAL EXPENSES',
      value: `LKR ${payload.summary.totalExpenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      sub: `Approved: LKR ${payload.summary.approvedExpenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      bg: [241, 245, 249] as [number, number, number],
      accent: [51, 65, 85] as [number, number, number],
    },
  ];

  const cardY = 39;
  const cardH = 19;
  const gap = 3.5;
  const usableW = pageWidth - 28;
  const cardW = (usableW - gap * (kpis.length - 1)) / kpis.length;

  kpis.forEach((kpi, idx) => {
    const x = 14 + idx * (cardW + gap);
    doc.setFillColor(...kpi.bg);
    doc.roundedRect(x, cardY, cardW, cardH, 2.5, 2.5, 'F');
    doc.setFillColor(...kpi.accent);
    doc.rect(x, cardY, 1.8, cardH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...kpi.accent);
    doc.text(kpi.label, x + 4.5, cardY + 5);

    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(kpi.value, x + 4.5, cardY + 11.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.sub, x + 4.5, cardY + 16.5);
  });

  // Main Task Report Template Table
  const tableStartY = cardY + cardH + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Task Completion & Status Report', 14, tableStartY - 1.5);

  const tableBody =
    payload.rows.length > 0
      ? payload.rows.map((row) => [
          row.taskCreationDate,
          row.role,
          row.name,
          `${row.completionPercentage}%`,
          row.taskStatus,
          row.taskCode,
          row.taskTitle,
          row.priority,
          row.superiorName,
          row.dueDate,
        ])
      : [['—', '—', 'No task records found for this reporting period', '0%', '—', '—', '—', '—', '—', '—']];

  autoTable(doc, {
    startY: tableStartY + 1,
    head: [
      [
        'Task Creation Date',
        'Role',
        'Name',
        'Completion %',
        'Task Status',
        'Task Code',
        'Task Title',
        'Priority',
        'Superior',
        'Due Date',
      ],
    ],
    body: tableBody,
    theme: 'grid',
    headStyles: {
      fillColor: [28, 134, 190],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'left',
      cellPadding: 2.8,
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 2.5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: 'middle',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 253],
    },
    columnStyles: {
      0: { cellWidth: 25 },
      1: { cellWidth: 20 },
      2: { cellWidth: 32, fontStyle: 'bold' },
      3: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: 22 },
      6: { cellWidth: 50 },
      7: { cellWidth: 18, halign: 'center' },
      8: { cellWidth: 30 },
      9: { cellWidth: 24 },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.column.index === 4) {
        const val = String(hookData.cell.raw || '').toLowerCase();
        if (val.includes('completed')) {
          hookData.cell.styles.fillColor = [230, 244, 234];
          hookData.cell.styles.textColor = [22, 101, 52];
        } else if (val.includes('progress')) {
          hookData.cell.styles.fillColor = [254, 247, 224];
          hookData.cell.styles.textColor = [146, 64, 14];
        } else if (val.includes('approval')) {
          hookData.cell.styles.fillColor = [224, 231, 255];
          hookData.cell.styles.textColor = [55, 48, 163];
        } else if (val.includes('rejected')) {
          hookData.cell.styles.fillColor = [252, 232, 230];
          hookData.cell.styles.textColor = [185, 28, 28];
        }
      }
    },
  });

  // Employee Performance Summary Table (if multiple records exist)
  if (payload.employeeSummaries && payload.employeeSummaries.length > 0) {
    const nextY = ((doc as any).lastAutoTable?.finalY || tableStartY + 20) + 8;
    const startY = nextY > pageHeight - 40 ? (doc.addPage(), 18) : nextY;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Team Member Performance Summary', 14, startY);

    autoTable(doc, {
      startY: startY + 2.5,
      head: [['Name', 'Role', 'Department', 'Assigned Superior', 'Total Tasks', 'Completed', 'In Progress', 'Pending Approval', 'Avg Completion %']],
      body: payload.employeeSummaries.map((emp) => [
        emp.name,
        emp.role,
        emp.department,
        emp.superiorName,
        String(emp.totalTasks),
        String(emp.completedTasks),
        String(emp.inProgressTasks),
        String(emp.pendingApprovalTasks),
        `${emp.avgCompletionPercentage.toFixed(1)}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
      styles: { fontSize: 7.8, cellPadding: 2.4 },
    });
  }

  // Expenses Table (if expenses occurred in the period)
  if (payload.expenses.length > 0) {
    const nextY = ((doc as any).lastAutoTable?.finalY || tableStartY + 20) + 8;
    const startY = nextY > pageHeight - 40 ? (doc.addPage(), 18) : nextY;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Expenses Summary', 14, startY);

    autoTable(doc, {
      startY: startY + 2.5,
      head: [['Date', 'Employee', 'Role', 'Category', 'Description', 'Status', 'Amount (LKR)']],
      body: payload.expenses.map((exp) => [
        exp.dateKey,
        exp.employeeName,
        exp.employeeRole,
        exp.category,
        exp.description,
        exp.status.toUpperCase(),
        exp.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [20, 103, 148], textColor: 255, fontSize: 8 },
      styles: { fontSize: 7.8, cellPadding: 2.4 },
      columnStyles: {
        6: { halign: 'right', fontStyle: 'bold' },
      },
    });
  }

  // Page Footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, pageHeight - 11, pageWidth - 14, pageHeight - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Design Asia Group (Pvt) Ltd • TaskVision Enterprise Reporting System • Confidential',
      14,
      pageHeight - 6.5,
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, pageHeight - 6.5, { align: 'right' });
  }

  return doc;
};

export const downloadReportPDF = async (payload: ReportExportPayload): Promise<string> => {
  const doc = await createBrandedReportPdfDoc(payload);
  const fileName = `${safeFileSlug(payload.filePrefix)}.pdf`;
  doc.save(fileName);
  return fileName;
};

export const previewReportPDF = async (payload: ReportExportPayload): Promise<void> => {
  const doc = await createBrandedReportPdfDoc(payload);
  const blobUrl = doc.output('bloburl');
  window.open(blobUrl as unknown as string, '_blank', 'noopener,noreferrer');
};

export const generateReportPDFBase64 = async (
  payload: ReportExportPayload,
): Promise<{ pdfBase64: string; fileName: string }> => {
  const doc = await createBrandedReportPdfDoc(payload);
  const fileName = `${safeFileSlug(payload.filePrefix)}.pdf`;
  const dataUri = doc.output('datauristring');
  return {
    pdfBase64: dataUri,
    fileName,
  };
};

/**
 * Ready-Made Google Sheets Compatible Template (.xlsx via ExcelJS)
 * Exact required leading template columns:
 *   Task Creation Date | Role | Name | Task Completion Percentage % | Task Status
 * followed by Task Code | Task Title | Priority | Assigned Superior | Due Date
 */
export const downloadGoogleSheetTemplateXlsx = async (
  payload: ReportExportPayload,
): Promise<string> => {
  const [{ default: ExcelJS }, { saveAs }] = await Promise.all([
    import('exceljs'),
    import('file-saver'),
  ]);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Design Asia Group - TaskVision';
  workbook.created = new Date();

  // ── Sheet 1: Ready-Made Google Sheet Task Template ─────────────────────────
  const sheet = workbook.addWorksheet('Task Report Template', {
    views: [{ state: 'frozen', ySplit: 5 }],
  });

  // Row 1: Brand Title Banner
  sheet.addRow(['DESIGN ASIA GROUP — TASK & OPERATIONS REPORT']);
  sheet.mergeCells('A1:J1');
  const titleCell = sheet.getCell('A1');
  titleCell.font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1C86BE' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 30;

  // Row 2: Subtitle & Period Metadata
  sheet.addRow([
    `Report: ${payload.title}  |  Period: ${payload.dateRangeLabel}  |  Prepared By: ${payload.preparedBy}  |  Generated: ${format(new Date(), 'yyyy-MM-dd HH:mm')}`,
  ]);
  sheet.mergeCells('A2:J2');
  const subCell = sheet.getCell('A2');
  subCell.font = { name: 'Arial', size: 9.5, italic: true, color: { argb: 'FF334155' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF3FA' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 20;

  // Row 3: Executive KPI Strip
  const kpiRow = sheet.addRow([
    'Total Tasks',
    payload.summary.totalTasks,
    'Completed',
    payload.summary.completedTasks,
    'Completion Rate',
    payload.summary.completionRate / 100,
    'Avg Progress',
    payload.summary.avgProgressPercentage / 100,
    'Total Expenses (LKR)',
    payload.summary.totalExpenses,
  ]);
  kpiRow.height = 22;
  kpiRow.eachCell((cell, col) => {
    const isLabel = col % 2 === 1;
    cell.font = {
      name: 'Arial',
      size: 9.5,
      bold: true,
      color: { argb: isLabel ? 'FF146794' : 'FF0F172A' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isLabel ? 'FFE4F4FC' : 'FFFFFFFF' },
    };
    cell.alignment = { horizontal: isLabel ? 'right' : 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFDADCE0' } },
      bottom: { style: 'thin', color: { argb: 'FFDADCE0' } },
      left: { style: 'thin', color: { argb: 'FFDADCE0' } },
      right: { style: 'thin', color: { argb: 'FFDADCE0' } },
    };
  });
  sheet.getCell('F3').numFmt = '0.0%';
  sheet.getCell('H3').numFmt = '0.0%';
  sheet.getCell('J3').numFmt = '#,##0.00';

  // Row 4: Spacer
  sheet.addRow([]);
  sheet.getRow(4).height = 8;

  // Row 5: Template Headers (Exact requested columns first!)
  const headers = [
    'Task Creation Date',
    'Role',
    'Name',
    'Task Completion Percentage %',
    'Task Status',
    'Task Code',
    'Task Title',
    'Priority',
    'Assigned Superior',
    'Due Date',
  ];
  const headerRow = sheet.addRow(headers);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F172A' } },
      bottom: { style: 'medium', color: { argb: 'FF1C86BE' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  // Enable AutoFilter on header row (native Google Sheets filter support)
  sheet.autoFilter = 'A5:J5';

  // Rows 6..N: Data Rows
  const dataStartRow = 6;
  payload.rows.forEach((row, index) => {
    const excelRow = sheet.addRow([
      row.taskCreationDate,
      row.role,
      row.name,
      row.completionPercentage / 100, // Stored as decimal with 0% format so Google Sheets formulas work!
      row.taskStatus,
      row.taskCode,
      row.taskTitle,
      row.priority,
      row.superiorName,
      row.dueDate,
    ]);
    excelRow.height = 21;
    const isEven = index % 2 === 1;

    excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: 'Arial', size: 9.5, color: { argb: 'FF1E293B' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };

      if (isEven) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFD' } };
      }

      if (colNumber === 1 || colNumber === 2 || colNumber === 6 || colNumber === 8 || colNumber === 10) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (colNumber === 4) {
        cell.numFmt = '0%';
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
      } else if (colNumber === 5) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        const st = row.rawStatus;
        if (st === 'completed') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F4EA' } };
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF166534' } };
        } else if (st === 'in_progress') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF7E0' } };
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF92400E' } };
        } else if (st === 'pending_approval') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } };
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF3730A3' } };
        } else if (st === 'rejected') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE8E6' } };
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FFB91C1C' } };
        } else {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF475569' } };
        }
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      }
    });
  });

  // Live Google Sheets Summary Formula Row
  if (payload.rows.length > 0) {
    const dataEndRow = dataStartRow + payload.rows.length - 1;
    const totalRow = sheet.addRow([
      'SUMMARY / AVG',
      '',
      { formula: `COUNTA(C${dataStartRow}:C${dataEndRow})` },
      { formula: `AVERAGE(D${dataStartRow}:D${dataEndRow})` },
      { formula: `COUNTIF(E${dataStartRow}:E${dataEndRow},"Completed")&" Completed"` },
      '',
      '',
      '',
      '',
      '',
    ]);
    totalRow.height = 24;
    totalRow.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4F4FC' } };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF1C86BE' } },
        bottom: { style: 'medium', color: { argb: 'FF1C86BE' } },
        left: { style: 'thin', color: { argb: 'FFBAE6FD' } },
        right: { style: 'thin', color: { argb: 'FFBAE6FD' } },
      };
      cell.alignment = { horizontal: col === 1 ? 'left' : 'center', vertical: 'middle' };
    });
    totalRow.getCell(3).numFmt = '0" records"';
    totalRow.getCell(4).numFmt = '0.0%';
  }

  sheet.columns = [
    { width: 20 }, // Task Creation Date
    { width: 15 }, // Role
    { width: 26 }, // Name
    { width: 28 }, // Task Completion Percentage %
    { width: 20 }, // Task Status
    { width: 16 }, // Task Code
    { width: 38 }, // Task Title
    { width: 13 }, // Priority
    { width: 24 }, // Assigned Superior
    { width: 16 }, // Due Date
  ];

  // ── Sheet 2: Overall Summary & Expenses ────────────────────────────────────
  const summarySheet = workbook.addWorksheet('Overall Summary');
  summarySheet.addRow(['DESIGN ASIA GROUP — OVERALL SUMMARY']);
  summarySheet.mergeCells('A1:G1');
  const sTitle = summarySheet.getCell('A1');
  sTitle.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  sTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  sTitle.alignment = { horizontal: 'center', vertical: 'middle' };
  summarySheet.getRow(1).height = 28;

  summarySheet.addRow(['Reporting Period', payload.dateRangeLabel]);
  summarySheet.addRow(['Generated At', format(new Date(), 'yyyy-MM-dd HH:mm:ss')]);
  summarySheet.addRow(['Prepared By', payload.preparedBy]);
  summarySheet.addRow([]);

  const metricHeader = summarySheet.addRow(['Category', 'Metric', 'Value']);
  metricHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1C86BE' } };
  });

  const metricRows: Array<[string, string, string | number]> = [
    ['Tasks', 'Total Tasks', payload.summary.totalTasks],
    ['Tasks', 'Completed Tasks', payload.summary.completedTasks],
    ['Tasks', 'In Progress Tasks', payload.summary.inProgressTasks],
    ['Tasks', 'Pending Superior Approval', payload.summary.pendingApprovalTasks],
    ['Tasks', 'Not Started / Pending', payload.summary.notStartedTasks],
    ['Tasks', 'Overdue Tasks', payload.summary.overdueTasks],
    ['Tasks', 'Completion Rate', `${payload.summary.completionRate.toFixed(1)}%`],
    ['Tasks', 'Average Progress %', `${payload.summary.avgProgressPercentage.toFixed(1)}%`],
    ['Expenses', 'Total Expenses (LKR)', payload.summary.totalExpenses],
    ['Expenses', 'Approved Expenses (LKR)', payload.summary.approvedExpenses],
  ];
  if (payload.inventory) {
    metricRows.push(
      ['Inventory', 'Total Active Items', payload.inventory.totalItems],
      ['Inventory', 'Low Stock Items', payload.inventory.lowStock],
      ['Inventory', 'Total Inventory Value (LKR)', payload.inventory.totalValue],
    );
  }
  metricRows.forEach((mr) => summarySheet.addRow(mr));

  if (payload.employeeSummaries && payload.employeeSummaries.length > 0) {
    summarySheet.addRow([]);
    const empHeader = summarySheet.addRow([
      'Employee Name',
      'Role',
      'Department',
      'Assigned Superior',
      'Total Tasks',
      'Completed',
      'Avg Completion %',
    ]);
    empHeader.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    });

    payload.employeeSummaries.forEach((emp) => {
      const r = summarySheet.addRow([
        emp.name,
        emp.role,
        emp.department,
        emp.superiorName,
        emp.totalTasks,
        emp.completedTasks,
        emp.avgCompletionPercentage / 100,
      ]);
      r.getCell(7).numFmt = '0.0%';
    });
  }

  summarySheet.columns = [
    { width: 24 },
    { width: 26 },
    { width: 22 },
    { width: 24 },
    { width: 14 },
    { width: 14 },
    { width: 18 },
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  const fileName = `${safeFileSlug(payload.filePrefix)}_GoogleSheet_Template.xlsx`;
  saveAs(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  );
  return fileName;
};

/**
 * Google Sheets Ready CSV export (exact same template columns, UTF-8 BOM encoded)
 */
export const downloadGoogleSheetCsv = (payload: ReportExportPayload): string => {
  const headers = [
    'Task Creation Date',
    'Role',
    'Name',
    'Task Completion Percentage %',
    'Task Status',
    'Task Code',
    'Task Title',
    'Priority',
    'Assigned Superior',
    'Due Date',
  ];

  const escape = (val: unknown) => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.join(','),
    ...payload.rows.map((r) =>
      [
        r.taskCreationDate,
        r.role,
        r.name,
        `${r.completionPercentage}%`,
        r.taskStatus,
        r.taskCode,
        r.taskTitle,
        r.priority,
        r.superiorName,
        r.dueDate,
      ]
        .map(escape)
        .join(','),
    ),
  ];

  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const fileName = `${safeFileSlug(payload.filePrefix)}_GoogleSheet.csv`;
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return fileName;
};
