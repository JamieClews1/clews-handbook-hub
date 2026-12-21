import { RamsRecordView } from "@/components/rams/RamsRecordView";
import { useHsAccess } from "@/hooks/useHsAccess";
import { canSign, ramsStatus, riskBand } from "@/lib/rams";
import { useEffect, useState, useRef } from "react";
import { useNavigate, Link, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ArrowLeft, Download, Languages, Loader2, CheckCircle, PenTool, ClipboardSignature, Pencil } from "lucide-react";
import { manageHref } from "@/lib/hs-manage-view";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import jsPDF from "jspdf";
import { SignaturePad } from "@/components/SignaturePad";
import { sanitizeHtml } from "@/lib/sanitize-html";

interface RAMS {
  status: string; version: number; archived_at: string | null; review_period_months: number; last_reviewed_at: string | null; assigned_users?: string[] | null;
  id: string;
  reference_code: string;
  title: string;
  title_pl?: string | null;
  title_uk?: string | null;
  title_ro?: string | null;
  applicable_to: string[];
  notice_to_drivers: string | null;
  notice_to_drivers_pl?: string | null;
  notice_to_drivers_uk?: string | null;
  notice_to_drivers_ro?: string | null;
  created_date: string;
  review_date: string;
  creator_signature: string | null;
  creator_name: string | null;
  signed_at: string | null;
  is_mandatory: boolean;
  user_types: string[];
}

interface Hazard {
  id: string;
  rams_id: string;
  activity: string;
  activity_pl?: string | null;
  activity_uk?: string | null;
  activity_ro?: string | null;
  potential_hazard: string;
  potential_hazard_pl?: string | null;
  potential_hazard_uk?: string | null;
  potential_hazard_ro?: string | null;
  who_at_risk: string;
  who_at_risk_pl?: string | null;
  who_at_risk_uk?: string | null;
  who_at_risk_ro?: string | null;
  initial_likelihood: number;
  initial_severity: number;
  control_measures: string;
  control_measures_pl?: string | null;
  control_measures_uk?: string | null;
  control_measures_ro?: string | null;
  residual_likelihood: number;
  residual_severity: number;
  notes: string | null;
  notes_pl?: string | null;
  notes_uk?: string | null;
  notes_ro?: string | null;
  display_order: number;
}

const LANGUAGES = [
  { code: 'EN', label: 'English' },
  { code: 'PL', label: 'Polski' },
  { code: 'UK', label: 'Українська' },
  { code: 'RO', label: 'Română' },
];

// Convert HTML to plain text for PDF rendering
const htmlToPlainText = (html: string): string => {
  if (!html) return '';
  
  // Create a temporary element to parse HTML
  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = html;
  
  const lines: string[] = [];
  
  const processNode = (node: Node, listCounter = { value: 0 }, isOrdered = false) => {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      const tagName = el.tagName.toLowerCase();
      
      if (tagName === 'ul') {
        el.childNodes.forEach(child => processNode(child, { value: 0 }, false));
      } else if (tagName === 'ol') {
        const counter = { value: 0 };
        el.childNodes.forEach(child => processNode(child, counter, true));
      } else if (tagName === 'li') {
        const text = el.textContent?.trim();
        if (text) {
          if (isOrdered) {
            listCounter.value++;
            lines.push(`${listCounter.value}. ${text}`);
          } else {
            lines.push(`• ${text}`);
          }
        }
      } else if (tagName === 'p' || tagName === 'div') {
        const text = el.textContent?.trim();
        if (text) lines.push(text);
      } else if (tagName === 'br') {
        // Skip line breaks, handled by structure
      } else {
        el.childNodes.forEach(child => processNode(child, listCounter, isOrdered));
      }
    } else if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      if (text && node.parentElement?.tagName.toLowerCase() === 'div') {
        lines.push(text);
      }
    }
  };
  
  tempDiv.childNodes.forEach(child => processNode(child));
  
  // If no structured content was found, fall back to simple text extraction
  if (lines.length === 0) {
    return tempDiv.textContent?.trim() || '';
  }
  
  return lines.join('\n');
};

const RAMSDetailPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const autoDownload = useRef(false);
  const { id } = useParams<{ id: string }>();
  const { user, loading } = useAuth();
  const { toast } = useToast();
  const access = useHsAccess();
  
  const [rams, setRams] = useState<RAMS | null>(null);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [language, setLanguage] = useState('EN');
  const [isDownloading, setIsDownloading] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  
  const [signedAt, setSignedAt] = useState<string | null>(null);
  const [showSignDialog, setShowSignDialog] = useState(false);
  const [signatureData, setSignatureData] = useState<string | null>(null);
  const [isSigning, setIsSigning] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [translatedContent, setTranslatedContent] = useState<{
    title: string;
    applicableTo: string[];
    noticeToDrivers: string;
    hazards: { activity: string; potentialHazard: string; whoAtRisk: string; controlMeasures: string; notes: string }[];
  } | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      navigate("/auth");
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    if (user && id) {
      fetchRAMS();
      fetchUserSignature();
      checkAdminRole();
    }
  }, [user, id]);

  const checkAdminRole = async () => {
    if (!user) return;
    const { data: adminData } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .eq('role', 'admin')
      .maybeSingle();
    setIsAdmin(!!adminData);
  };

  useEffect(() => {
    if (rams) {
      fetchHazards(rams.id);
    }
  }, [rams]);

  // Use stored translations when language changes
  useEffect(() => {
    if (!rams || language === 'EN') {
      setTranslatedContent(null);
      return;
    }

    const langSuffix = language.toLowerCase() as 'pl' | 'uk' | 'ro';
    const titleKey = `title_${langSuffix}` as keyof RAMS;
    const noticeKey = `notice_to_drivers_${langSuffix}` as keyof RAMS;

    // Check if we have stored translations
    const hasStoredTranslations = rams[titleKey];

    if (hasStoredTranslations) {
      // Use stored translations
      setTranslatedContent({
        title: (rams[titleKey] as string) || rams.title,
        applicableTo: rams.applicable_to, // Keep original as these are not translated
        noticeToDrivers: (rams[noticeKey] as string) || rams.notice_to_drivers || '',
        hazards: hazards.map(h => {
          const activityKey = `activity_${langSuffix}` as keyof Hazard;
          const hazardKey = `potential_hazard_${langSuffix}` as keyof Hazard;
          const riskKey = `who_at_risk_${langSuffix}` as keyof Hazard;
          const controlKey = `control_measures_${langSuffix}` as keyof Hazard;
          const notesKey = `notes_${langSuffix}` as keyof Hazard;
          
          return {
            activity: (h[activityKey] as string) || h.activity,
            potentialHazard: (h[hazardKey] as string) || h.potential_hazard,
            whoAtRisk: (h[riskKey] as string) || h.who_at_risk,
            controlMeasures: (h[controlKey] as string) || h.control_measures,
            notes: (h[notesKey] as string) || h.notes || '',
          };
        }),
      });
    } else {
      // No stored translations available - show message
      toast({
        title: "Translation Not Available",
        description: "This document has not been translated yet. Showing English version.",
        variant: "destructive",
      });
      setTranslatedContent(null);
    }
  }, [language, rams, hazards]);

  const fetchRAMS = async () => {
    setLoadingData(true);
    const { data, error } = await supabase
      .from("rams")
      .select("*")
      .eq("id", id)
      .single();

    if (error) {
      toast({ title: "Error", description: "Failed to load RAMS", variant: "destructive" });
      navigate("/rams");
    } else {
      setRams(data as RAMS);
    }
    setLoadingData(false);
  };

  const fetchHazards = async (ramsId: string) => {
    const { data, error } = await supabase
      .from("rams_hazards")
      .select("*")
      .eq("rams_id", ramsId)
      .order("display_order");

    if (!error) {
      setHazards((data as Hazard[]) || []);
    }
  };

  const fetchUserSignature = async () => {
    if (!user || !id) return;
    
    const { data } = await supabase
      .from("rams_user_signatures")
      .select("signed_at, version")
      .eq("user_id", user.id)
      .eq("rams_id", id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();

    setSignedAt(data?.version === (rams?.version ?? 1) ? data.signed_at : null);
  };

  const handleSignRAMS = async () => {
    if (!rams || !signatureData || !user || !canSign(ramsStatus(rams))) return;
    
    setIsSigning(true);
    try {
      const { error } = await supabase
        .from("rams_user_signatures")
        .insert({
          rams_id: rams.id,
          user_id: user.id,
          signature_image: signatureData,
          language,
          device: window.innerWidth < 768 ? "Phone" : window.innerWidth < 1100 ? "Tablet" : "Computer",
        });

      if (error) throw error;

      toast({
        title: "RAMS Signed",
        description: `You have successfully signed ${rams.reference_code}`,
      });

      setShowSignDialog(false);
      setSignatureData(null);
      fetchUserSignature();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsSigning(false);
    }
  };

  // Helper to get translated text from stored translations
  const getTranslatedText = (field: keyof RAMS, fallback: string): string => {
    if (language === 'EN' || !rams) return fallback;
    const langSuffix = language.toLowerCase();
    const translatedField = `${field}_${langSuffix}` as keyof RAMS;
    return (rams[translatedField] as string) || fallback;
  };

  const getTranslatedHazardText = (hazard: Hazard, field: string, fallback: string): string => {
    if (language === 'EN') return fallback;
    const langSuffix = language.toLowerCase();
    const translatedField = `${field}_${langSuffix}` as keyof Hazard;
    return (hazard[translatedField] as string) || fallback;
  };

  const getRiskColor = (risk: number): [number, number, number] => {
    if (risk <= 4) return [34, 197, 94];
    if (risk <= 9) return [234, 179, 8];
    if (risk <= 15) return [239, 68, 68];
    return [153, 27, 27];
  };

  const handleDownloadPDF = async () => {
    if (!rams) return;
    setIsDownloading(true);
    
    try {
      // Use stored translations for hazards
      const translatedHazards = hazards.map(h => ({
        activity: getTranslatedHazardText(h, 'activity', h.activity),
        potentialHazard: getTranslatedHazardText(h, 'potential_hazard', h.potential_hazard),
        whoAtRisk: getTranslatedHazardText(h, 'who_at_risk', h.who_at_risk),
        controlMeasures: getTranslatedHazardText(h, 'control_measures', h.control_measures),
        notes: getTranslatedHazardText(h, 'notes', h.notes || ''),
      }));

      // Static labels - keep in English (or could add a labels translation table later)
      const t = {
        title: getTranslatedText('title', rams.title),
        appendixHeader: 'Appendix A – Risk assessment template',
        nameOfAssessor: 'Name of assessor:',
        date: 'Date:',
        time: 'Time:',
        location: 'Location:',
        taskBeingAssessed: 'Task being assessed:',
        whatIsHazard: 'What is the hazard',
        whoMightBeHarmed: 'Who might be harmed?',
        howMightBeHarmed: 'How might people be harmed?',
        existingRiskControl: 'Existing risk control measures',
        riskRating: 'Risk rating',
        additionalControls: 'Additional controls',
        newRiskRating: 'New risk rating (residual)',
        actionByWhom: 'Action / monitored by whom?',
        actionByWhen: 'Action / monitored by when?',
        reviewDate: 'Review date:',
        signature: 'Signature:',
        L: 'L',
        C: 'C',
        R: 'R',
        hazards: translatedHazards,
      };

      // Generate PDF - Landscape for table format
      const doc = new jsPDF({ orientation: 'landscape' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 10;
      let y = 15;

      // Colors matching the template
      const darkBlue: [number, number, number] = [0, 51, 102];
      const lightBlue: [number, number, number] = [230, 240, 255];
      const borderColor: [number, number, number] = [0, 51, 102];

      // Helper function to draw cell with border
      const drawCell = (x: number, yPos: number, w: number, h: number, text: string, options?: { 
        fontSize?: number; 
        fontStyle?: 'normal' | 'bold'; 
        align?: 'left' | 'center';
        textColor?: [number, number, number];
        fillColor?: [number, number, number];
        valign?: 'top' | 'middle';
      }) => {
        doc.setDrawColor(...borderColor);
        doc.setLineWidth(0.3);
        if (options?.fillColor) {
          doc.setFillColor(...options.fillColor);
          doc.rect(x, yPos, w, h, 'FD');
        } else {
          doc.rect(x, yPos, w, h);
        }
        
        doc.setFontSize(options?.fontSize || 8);
        doc.setFont('helvetica', options?.fontStyle || 'normal');
        doc.setTextColor(...(options?.textColor || [0, 0, 0]));
        
        const padding = 2;
        const maxWidth = w - padding * 2;
        const lines = doc.splitTextToSize(text, maxWidth);
        
        let textY = yPos + padding + 3;
        if (options?.valign === 'middle') {
          const textHeight = lines.length * (options?.fontSize || 8) * 0.35;
          textY = yPos + (h - textHeight) / 2 + 3;
        }
        
        if (options?.align === 'center') {
          lines.forEach((line: string, idx: number) => {
            const lineWidth = doc.getTextWidth(line);
            doc.text(line, x + (w - lineWidth) / 2, textY + idx * ((options?.fontSize || 8) * 0.4));
          });
        } else {
          doc.text(lines, x + padding, textY);
        }
      };

      // Appendix A Header
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...darkBlue);
      doc.text(t.appendixHeader, margin, y);
      y += 8;

      // Scenario/Description line (using RAMS title and applicable info)
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      const scenarioText = `${rams.reference_code}: ${t.title}${rams.applicable_to.length > 0 ? ` - Applicable to: ${rams.applicable_to.join(', ')}` : ''}`;
      const scenarioLines = doc.splitTextToSize(scenarioText, pageWidth - 2 * margin);
      doc.text(scenarioLines, margin, y);
      y += scenarioLines.length * 4 + 4;

      // Assessor Details Table
      const headerRowHeight = 8;
      const col1Width = 40;
      const col2Width = 80;
      const col3Width = 30;
      const col4Width = pageWidth - 2 * margin - col1Width - col2Width - col3Width;

      // Row 1: Name of assessor | [value] | Date | [value]
      drawCell(margin, y, col1Width, headerRowHeight, t.nameOfAssessor, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, valign: 'middle' });
      drawCell(margin + col1Width, y, col2Width, headerRowHeight, rams.creator_name || '', { valign: 'middle' });
      drawCell(margin + col1Width + col2Width, y, col3Width, headerRowHeight, t.date, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, valign: 'middle' });
      drawCell(margin + col1Width + col2Width + col3Width, y, col4Width, headerRowHeight, format(new Date(rams.created_date), "dd/MM/yyyy"), { valign: 'middle' });
      y += headerRowHeight;

      // Row 2: Time | [value] | Location | [value]
      drawCell(margin, y, col1Width, headerRowHeight, t.time, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, valign: 'middle' });
      drawCell(margin + col1Width, y, col2Width, headerRowHeight, '', { valign: 'middle' });
      drawCell(margin + col1Width + col2Width, y, col3Width, headerRowHeight, t.location, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, valign: 'middle' });
      drawCell(margin + col1Width + col2Width + col3Width, y, col4Width, headerRowHeight, '', { valign: 'middle' });
      y += headerRowHeight;

      // Row 3: Task being assessed | [value spanning rest]
      drawCell(margin, y, col1Width, headerRowHeight, t.taskBeingAssessed, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, valign: 'middle' });
      drawCell(margin + col1Width, y, pageWidth - 2 * margin - col1Width, headerRowHeight, t.title, { valign: 'middle' });
      y += headerRowHeight + 3;

      // Main Risk Assessment Table
      // Column widths for the main table
      const tableWidth = pageWidth - 2 * margin;
      const colWidths = {
        hazard: tableWidth * 0.10,
        whoHarmed: tableWidth * 0.08,
        howHarmed: tableWidth * 0.10,
        existingControl: tableWidth * 0.14,
        riskL: tableWidth * 0.03,
        riskC: tableWidth * 0.03,
        riskR: tableWidth * 0.03,
        additionalControl: tableWidth * 0.12,
        newL: tableWidth * 0.03,
        newC: tableWidth * 0.03,
        newR: tableWidth * 0.03,
        byWhom: tableWidth * 0.12,
        byWhen: tableWidth * 0.12,
      };

      // Header Row 1 - Main headers with merged cells
      const headerHeight = 12;
      const subHeaderHeight = 8;
      
      let x = margin;
      drawCell(x, y, colWidths.hazard, headerHeight + subHeaderHeight, t.whatIsHazard, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      x += colWidths.hazard;
      drawCell(x, y, colWidths.whoHarmed, headerHeight + subHeaderHeight, t.whoMightBeHarmed, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      x += colWidths.whoHarmed;
      drawCell(x, y, colWidths.howHarmed, headerHeight + subHeaderHeight, t.howMightBeHarmed, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      x += colWidths.howHarmed;
      drawCell(x, y, colWidths.existingControl, headerHeight + subHeaderHeight, t.existingRiskControl, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      x += colWidths.existingControl;
      
      // Risk rating header (merged across L, C, R)
      const riskColsWidth = colWidths.riskL + colWidths.riskC + colWidths.riskR;
      drawCell(x, y, riskColsWidth, headerHeight, t.riskRating, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      // Sub-headers L, C, R
      drawCell(x, y + headerHeight, colWidths.riskL, subHeaderHeight, t.L, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      drawCell(x + colWidths.riskL, y + headerHeight, colWidths.riskC, subHeaderHeight, t.C, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      drawCell(x + colWidths.riskL + colWidths.riskC, y + headerHeight, colWidths.riskR, subHeaderHeight, t.R, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      x += riskColsWidth;
      
      drawCell(x, y, colWidths.additionalControl, headerHeight + subHeaderHeight, t.additionalControls, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      x += colWidths.additionalControl;
      
      // New risk rating header (merged across L, C, R)
      const newRiskColsWidth = colWidths.newL + colWidths.newC + colWidths.newR;
      drawCell(x, y, newRiskColsWidth, headerHeight, t.newRiskRating, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle', fontSize: 7 });
      // Sub-headers L, C, R
      drawCell(x, y + headerHeight, colWidths.newL, subHeaderHeight, t.L, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      drawCell(x + colWidths.newL, y + headerHeight, colWidths.newC, subHeaderHeight, t.C, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      drawCell(x + colWidths.newL + colWidths.newC, y + headerHeight, colWidths.newR, subHeaderHeight, t.R, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle' });
      x += newRiskColsWidth;
      
      drawCell(x, y, colWidths.byWhom, headerHeight + subHeaderHeight, t.actionByWhom, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle', fontSize: 7 });
      x += colWidths.byWhom;
      drawCell(x, y, colWidths.byWhen, headerHeight + subHeaderHeight, t.actionByWhen, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, align: 'center', valign: 'middle', fontSize: 7 });
      
      y += headerHeight + subHeaderHeight;

      // Data rows for each hazard
      t.hazards.forEach((hazard, idx) => {
        const originalHazard = hazards[idx];
        
        // Calculate row height based on content
        const controlMeasuresText = htmlToPlainText(hazard.controlMeasures);
        const notesText = hazard.notes ? htmlToPlainText(hazard.notes) : '';
        
        // Estimate heights for each cell
        doc.setFontSize(7);
        const hazardLines = doc.splitTextToSize(hazard.potentialHazard, colWidths.hazard - 4);
        const whoLines = doc.splitTextToSize(hazard.whoAtRisk, colWidths.whoHarmed - 4);
        const howLines = doc.splitTextToSize(hazard.activity, colWidths.howHarmed - 4);
        const controlLines = doc.splitTextToSize(controlMeasuresText, colWidths.existingControl - 4);
        const notesLines = doc.splitTextToSize(notesText, colWidths.additionalControl - 4);
        
        const maxLines = Math.max(hazardLines.length, whoLines.length, howLines.length, controlLines.length, notesLines.length, 4);
        const rowHeight = Math.max(25, maxLines * 3 + 6);
        
        // Check if we need a new page
        if (y + rowHeight > pageHeight - 25) {
          doc.addPage();
          y = 15;
        }
        
        const initialRisk = originalHazard.initial_likelihood * originalHazard.initial_severity;
        const residualRisk = originalHazard.residual_likelihood * originalHazard.residual_severity;
        
        x = margin;
        drawCell(x, y, colWidths.hazard, rowHeight, hazard.potentialHazard, { fontSize: 7 });
        x += colWidths.hazard;
        drawCell(x, y, colWidths.whoHarmed, rowHeight, hazard.whoAtRisk, { fontSize: 7 });
        x += colWidths.whoHarmed;
        drawCell(x, y, colWidths.howHarmed, rowHeight, hazard.activity, { fontSize: 7 });
        x += colWidths.howHarmed;
        drawCell(x, y, colWidths.existingControl, rowHeight, controlMeasuresText, { fontSize: 7 });
        x += colWidths.existingControl;
        
        // Initial risk L, C (Likelihood, Consequence/Severity), R (Risk)
        drawCell(x, y, colWidths.riskL, rowHeight, String(originalHazard.initial_likelihood), { fontSize: 7, align: 'center', valign: 'middle' });
        x += colWidths.riskL;
        drawCell(x, y, colWidths.riskC, rowHeight, String(originalHazard.initial_severity), { fontSize: 7, align: 'center', valign: 'middle' });
        x += colWidths.riskC;
        drawCell(x, y, colWidths.riskR, rowHeight, String(initialRisk), { fontSize: 7, align: 'center', valign: 'middle' });
        x += colWidths.riskR;
        
        // Additional controls (using notes field)
        drawCell(x, y, colWidths.additionalControl, rowHeight, notesText, { fontSize: 7 });
        x += colWidths.additionalControl;
        
        // Residual risk L, C, R
        drawCell(x, y, colWidths.newL, rowHeight, String(originalHazard.residual_likelihood), { fontSize: 7, align: 'center', valign: 'middle' });
        x += colWidths.newL;
        drawCell(x, y, colWidths.newC, rowHeight, String(originalHazard.residual_severity), { fontSize: 7, align: 'center', valign: 'middle' });
        x += colWidths.newC;
        drawCell(x, y, colWidths.newR, rowHeight, String(residualRisk), { fontSize: 7, align: 'center', valign: 'middle' });
        x += colWidths.newR;
        
        // Action monitored by whom / when (empty for now - could be extended later)
        drawCell(x, y, colWidths.byWhom, rowHeight, '', { fontSize: 7 });
        x += colWidths.byWhom;
        drawCell(x, y, colWidths.byWhen, rowHeight, '', { fontSize: 7 });
        
        y += rowHeight;
      });

      // Footer: Review date and Signature
      y += 5;
      if (y + 12 > pageHeight - 10) {
        doc.addPage();
        y = 15;
      }
      
      const footerCol1 = 35;
      const footerCol2 = (pageWidth - 2 * margin - footerCol1 * 2) / 2;
      
      drawCell(margin, y, footerCol1, 10, t.reviewDate, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, valign: 'middle' });
      drawCell(margin + footerCol1, y, footerCol2, 10, format(new Date(rams.review_date), "dd/MM/yyyy"), { valign: 'middle' });
      drawCell(margin + footerCol1 + footerCol2, y, footerCol1, 10, t.signature, { fontStyle: 'bold', textColor: darkBlue, fillColor: lightBlue, valign: 'middle' });
      
      // Add signature image if available
      const sigCellX = margin + footerCol1 * 2 + footerCol2;
      const sigCellWidth = pageWidth - 2 * margin - footerCol1 * 2 - footerCol2;
      drawCell(sigCellX, y, sigCellWidth, 10, '', { valign: 'middle' });
      
      if (rams.creator_signature) {
        try {
          doc.addImage(rams.creator_signature, 'PNG', sigCellX + 2, y + 1, 25, 8);
        } catch (e) {
          // Signature image failed to load
        }
      }

      const langSuffix = language !== 'EN' ? `-${language}` : '';
      doc.save(`${rams.reference_code}${langSuffix}.pdf`);
      
      toast({ title: "Success", description: "PDF downloaded successfully" });
    } catch (error) {
      console.error('PDF generation error:', error);
      toast({ title: "Error", description: "Failed to generate PDF", variant: "destructive" });
    } finally {
      setIsDownloading(false);
    }
  };

  useEffect(() => {
    if (searchParams.get("download") === "1" && rams && hazards.length && !autoDownload.current) {
      autoDownload.current = true;
      void handleDownloadPDF();
    }
  }, [rams, hazards, searchParams]);

  useEffect(() => { if (rams) void fetchUserSignature(); }, [rams?.version]);

  if (loading || loadingData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user || !rams) {
    return null;
  }

  const signed = !!signedAt;

  return (
    <div className="brand-v2 min-h-screen">
      <RamsRecordView
        rams={rams} title={translatedContent?.title || rams.title}
        notice={translatedContent?.noticeToDrivers || rams.notice_to_drivers || ""}
        hazards={hazards.map((h, i) => ({ ...h,
          potentialHazard: translatedContent?.hazards[i]?.potentialHazard || h.potential_hazard,
          whoAtRisk: translatedContent?.hazards[i]?.whoAtRisk || h.who_at_risk,
          controlMeasures: translatedContent?.hazards[i]?.controlMeasures || h.control_measures,
          activity: translatedContent?.hazards[i]?.activity || h.activity,
          notes: translatedContent?.hazards[i]?.notes || h.notes || "",
        }))}
        language={language} languages={LANGUAGES.filter(l => l.code === 'EN' || !!rams[`title_${l.code.toLowerCase()}` as keyof RAMS])}
        onLanguage={setLanguage} onDownload={handleDownloadPDF} downloading={isDownloading}
        selfSignBlocked={access.isSharedLogin ? "Shared logins cannot sign. Sign in with your own account." : null} mySignedAt={signedAt} onSign={() => setShowSignDialog(true)} isAdmin={access.canManage}
        canManage={access.canManage} onChanged={() => { void fetchRAMS(); void fetchUserSignature(); }}
      />

      {/* Sign RAMS Dialog */}
      <Dialog open={showSignDialog} onOpenChange={setShowSignDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Sign RAMS Document</DialogTitle>
            <DialogDescription>
              Sign to confirm you have read and understood <strong>{rams.reference_code} - {rams.title}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <p className="text-sm text-muted-foreground mb-4">
              By signing below, you acknowledge that you have read, understood, and will comply with the safety procedures outlined in this RAMS document.
            </p>
            <SignaturePad
              onSave={setSignatureData}
              onCancel={() => setSignatureData(null)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setShowSignDialog(false);
              setSignatureData(null);
            }}>
              Cancel
            </Button>
            <Button 
              onClick={handleSignRAMS} 
              disabled={!signatureData || isSigning}
            >
              {isSigning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Signing...
                </>
              ) : (
                "Confirm Signature"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default RAMSDetailPage;
