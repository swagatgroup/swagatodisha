import { useState, useEffect } from 'react';
import { DocumentIcon, EyeIcon, ArrowDownTrayIcon, PrinterIcon } from '@heroicons/react/24/outline';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import api from '../../utils/api';
import { useSession } from '../../contexts/SessionContext';
import { requiredQualifications, resolveAdmissionLevel, qualificationTotals, QUALIFICATION_DOCUMENTS, QUALIFICATION_LABELS, QUALIFICATION_LEVELS } from '../../utils/qualifications';
import { studentUndertaking, agentUndertaking } from '../../utils/undertakingText';

const ApplicationPDFGenerator = ({ formData, application, onPDFGenerated, onCancel, skipDocumentValidation = false, autoGenerate = false, hideUI = false, colleges: propColleges }) => {
    const [isGenerating, setIsGenerating] = useState(false);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [error, setError] = useState(null);
    const [fetchedColleges, setFetchedColleges] = useState([]);
    const { selectedSession } = useSession();

    // Use propColleges if provided, otherwise fallback to fetchedColleges
    const colleges = propColleges || fetchedColleges;

    // Fetch colleges for display
    useEffect(() => {
        if (propColleges && propColleges.length > 0) return; // Don't fetch if provided via props
        const fetchColleges = async () => {
            try {
                const response = await api.get('/api/colleges/public');
                if (response.data.success) {
                    setFetchedColleges(response.data.data || []);
                }
            } catch (error) {
                console.error('Error fetching colleges:', error);
            }
        };
        fetchColleges();
    }, []);

    // Auto generate PDF if requested
    useEffect(() => {
        if (autoGenerate && !isGenerating && !pdfUrl) {
            generatePDF();
        }
    }, [autoGenerate, isGenerating, pdfUrl]);

    // Helper function to add footer and page numbers
    const addFooter = (pdf, pageNum, totalPages, pdfContent, pageWidth, pageHeight) => {
        const footerY = pageHeight - 10;
        
        // Compact footer background
        pdf.setFillColor(248, 250, 252);
        pdf.rect(0, footerY - 5, pageWidth, 10, 'F');
        
        // Top border line
        pdf.setDrawColor(220, 220, 220);
        pdf.setLineWidth(0.3);
        pdf.line(10, footerY - 5, pageWidth - 10, footerY - 5);
        
        // Left side - Application info
        pdf.setFontSize(6);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(100, 100, 100);
        pdf.text(`App ID: ${pdfContent.applicationId}`, 12, footerY - 1);
        
        // Center - Company info (Link)
        pdf.setTextColor(0, 102, 204);
        pdf.setFontSize(6);
        pdf.text('www.swagatodisha.com', pageWidth / 2, footerY - 1, { align: 'center' });
        
        // Right side - Page number
        pdf.setTextColor(100, 100, 100);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6);
        pdf.text(`Page ${pageNum} of ${totalPages}`, pageWidth - 12, footerY - 1, { align: 'right' });
    };

    // Course record from the institutes list (gives the admission level)
    const findCourse = (courseDetails = {}) => {
        const collegeId = courseDetails.selectedCollege?._id || courseDetails.selectedCollege;
        const college = colleges.find(c => String(c._id) === String(collegeId));
        const name = String(courseDetails.selectedCourse || courseDetails.courseName || '').trim().toLowerCase();
        return college?.courses?.find(c => String(c.courseName || '').trim().toLowerCase() === name) || null;
    };

    // Documents as { type: { url, name } } whether they come as an array (saved) or an object (form)
    const documentMap = (documents) => {
        const map = {};
        const add = (type, doc) => {
            const url = doc?.filePath || doc?.downloadUrl || doc?.url;
            if (type && url) map[type] = { ...doc, url };
        };
        if (Array.isArray(documents)) documents.forEach(d => add(d.documentType || d.type, d));
        else if (documents && typeof documents === 'object') Object.entries(documents).forEach(([k, d]) => add(k, d));
        return map;
    };

    const generatePDF = async () => {
        setIsGenerating(true);
        setError(null);

        try {
            const pdfContent = createPDFContent(formData, application);
            // Saved documents, plus any uploaded on the form since the application was loaded
            const docs = { ...documentMap(application?.documents), ...documentMap(formData?.documents) };
            const course = findCourse(pdfContent.courseDetails);

            // Validate mandatory documents before generating PDF
            if (!skipDocumentValidation) {
                const admissionType = pdfContent.courseDetails.admissionType || 'paid';
                const pd = pdfContent.personalDetails;
                const needed = [['passport_photo', 'Passport Size Photo'], ['aadhar_card', 'Aadhar Card']];
                if (admissionType !== 'paid') {
                    // PM/CM Kisan are numbers on the form (checked by form validation), not uploads
                    needed.push(['caste_certificate', 'Caste Certificate'], ['income_certificate', 'Income Certificate'], ['resident_certificate', 'Resident Certificate']);
                }
                if (pd.hasDisability) needed.push(['disability_certificate', 'Disability Certificate']);
                if (pd.isExServiceman) needed.push(['ex_serviceman_certificate', 'Ex-Serviceman Certificate']);
                const missingLabels = needed.filter(([key]) => !docs[key]).map(([, label]) => label);
                requiredQualifications(resolveAdmissionLevel(course, pdfContent.courseDetails.stream)).forEach(level => {
                    if (!QUALIFICATION_DOCUMENTS[level].some(key => docs[key])) {
                        missingLabels.push(`${QUALIFICATION_LABELS[level]} Marksheet / Certificate`);
                    }
                });
                if (missingLabels.length > 0) {
                    setError(`Cannot generate PDF. Please upload all mandatory documents: ${missingLabels.join(", ")}`);
                    setIsGenerating(false);
                    return;
                }
            }

            // 4 PAGES (a page 3 with many qualifications may continue on an extra page):
            // 1. Student details  2. Photo, undertaking and signatures (student, and agent when involved)
            // 3. Previous qualifications with marks, and the uploaded documents  4. Terms, declaration, signatures

            // ==========================================
            // FETCH IMAGES BEFORE PDF GENERATION
            // ==========================================
            // Any image (passport photo, selfie, signature) as a JPEG data URL with its size; null if it fails
            const loadImage = (url) => new Promise((resolve) => {
                if (!url || url.includes('example.com')) return resolve(null);
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = img.naturalWidth;
                        canvas.height = img.naturalHeight;
                        const ctx = canvas.getContext('2d');
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, canvas.width, canvas.height);
                        ctx.drawImage(img, 0, 0);
                        resolve({ data: canvas.toDataURL('image/jpeg', 0.85), ratio: img.naturalWidth / img.naturalHeight });
                    } catch (e) { resolve(null); }
                };
                img.onerror = () => resolve(null);
                img.src = url;
            });

            let logoBase64 = null;
            let logoRatio = 1;
            try {
                const response = await fetch('/Swagat_Logo.png');
                const blob = await response.blob();
                logoBase64 = await new Promise((resolve) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result);
                    reader.readAsDataURL(blob);
                });
                logoRatio = await new Promise((resolve) => {
                    const img = new Image();
                    img.onload = () => resolve(img.width / img.height);
                    img.onerror = () => resolve(1);
                    img.src = logoBase64;
                });
            } catch(e) { console.log('Logo load failed', e); }

            const u = pdfContent.undertaking || {};
            const [passportPhoto, studentSelfie, studentSignature, agentSelfie, agentSignature] = await Promise.all([
                loadImage(docs.passport_photo?.url),
                loadImage(u.studentPhotoUrl),
                loadImage(u.studentSignatureUrl),
                loadImage(u.agentPhotoUrl),
                loadImage(u.agentSignatureUrl),
            ]);

            const pdf = new jsPDF('p', 'mm', 'a4');
            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            const NAVY = [25, 42, 86];
            const leftColX = 15;
            const fullWidth = pageWidth - 30;
            const contentBottom = pageHeight - 22; // keep clear of the footer

            pdf.setFont('times', 'normal');

            const drawPageBorders = (p) => {
                p.setDrawColor(...NAVY);
                p.setLineWidth(1.0);
                p.rect(10, 10, pageWidth - 20, pageHeight - 20);
                p.setLineWidth(0.3);
                p.rect(12, 12, pageWidth - 24, pageHeight - 24);

                // Watermark
                if (logoBase64) {
                    p.setGState(new p.GState({opacity: 0.1}));
                    let wmHeight = 60;
                    let wmWidth = wmHeight * logoRatio;
                    if (wmWidth > pageWidth - 60) {
                        wmWidth = pageWidth - 60;
                        wmHeight = wmWidth / logoRatio;
                    }
                    p.addImage(logoBase64, 'PNG', (pageWidth - wmWidth)/2, (pageHeight - wmHeight)/2, wmWidth, wmHeight);
                    p.setGState(new p.GState({opacity: 1.0}));
                }
            };

            const fmtDate = (raw) => {
                if (!raw) return '';
                const d = new Date(raw);
                if (Number.isNaN(d.getTime())) return String(raw);
                return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
            };
            const today = fmtDate(new Date());

            const pageTitle = (title, y) => {
                pdf.setTextColor(...NAVY);
                pdf.setFont('times', 'bold');
                pdf.setFontSize(15);
                pdf.text(title, pageWidth / 2, y, { align: 'center' });
                const w = pdf.getTextWidth(title);
                pdf.setDrawColor(...NAVY);
                pdf.setLineWidth(0.5);
                pdf.line((pageWidth - w) / 2, y + 1.5, (pageWidth + w) / 2, y + 1.5);
                pdf.setTextColor(0, 0, 0);
            };

            const sectionHeading = (text, y) => {
                pdf.setFont('times', 'bold');
                pdf.setFontSize(9.5);
                pdf.setTextColor(...NAVY);
                pdf.text(text, leftColX, y);
                pdf.setDrawColor(...NAVY);
                pdf.setLineWidth(0.3);
                pdf.line(leftColX, y + 1.2, leftColX + fullWidth, y + 1.2);
                pdf.setTextColor(0, 0, 0);
                return y + 6.5;
            };

            // Boxed field: label above, value inside (shrinks to fit, then cuts with …)
            const drawBoxedField = (label, value, x, y, w, h = 8) => {
                pdf.setFont('times', 'normal');
                pdf.setFontSize(7);
                pdf.setTextColor(60, 60, 60);
                pdf.text(label, x, y - 1.3);
                pdf.setDrawColor(50, 50, 50);
                pdf.setLineWidth(0.3);
                pdf.rect(x, y, w, h);
                pdf.setFont('times', 'bold');
                pdf.setTextColor(0, 0, 0);
                let text = (value === undefined || value === null || String(value).trim() === '' ? 'N/A' : String(value)).replace(/\s+/g, ' ').trim();
                let size = 8.5;
                pdf.setFontSize(size);
                while (pdf.getTextWidth(text) > w - 3 && size > 6.5) {
                    size -= 0.5;
                    pdf.setFontSize(size);
                }
                while (pdf.getTextWidth(text) > w - 3 && text.length > 3) text = `${text.slice(0, -2)}…`;
                pdf.text(text, x + 1.5, y + h / 2 + 1.3);
            };

            // A row of fields across the page; widths are fractions of the full width
            const ROW = 12.5;
            const fieldRow = (fields, y) => {
                const gap = 4;
                const totalGap = gap * (fields.length - 1);
                let x = leftColX;
                fields.forEach(([label, value, frac]) => {
                    const w = (fullWidth - totalGap) * (frac || 1 / fields.length);
                    drawBoxedField(label, value, x, y, w);
                    x += w + gap;
                });
                return y + ROW;
            };

            const wrapText = (text, x, y, width, size = 9.5, lineH = 4.4) => {
                pdf.setFont('times', 'normal');
                pdf.setFontSize(size);
                pdf.setTextColor(0, 0, 0);
                const lines = pdf.splitTextToSize(text, width);
                pdf.text(lines, x, y);
                return y + lines.length * lineH;
            };

            const imageBox = (img, x, y, w, h, emptyLines) => {
                pdf.setDrawColor(0, 0, 0);
                pdf.setLineWidth(0.4);
                pdf.rect(x, y, w, h);
                if (img) {
                    // Fit inside the box without stretching
                    let iw = w - 1;
                    let ih = iw / img.ratio;
                    if (ih > h - 1) { ih = h - 1; iw = ih * img.ratio; }
                    pdf.addImage(img.data, 'JPEG', x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
                } else {
                    pdf.setFont('times', 'normal');
                    pdf.setFontSize(8);
                    pdf.setTextColor(120, 120, 120);
                    emptyLines.forEach((line, i) => pdf.text(line, x + w / 2, y + h / 2 - 2 + i * 4, { align: 'center' }));
                    pdf.setTextColor(0, 0, 0);
                }
            };

            const pd = pdfContent.personalDetails;
            const cd = pdfContent.contactDetails;
            const crs = pdfContent.courseDetails;
            const gd = pdfContent.guardianDetails;
            const instituteName = crs.institutionName
                || (colleges.find(c => c._id === crs.selectedCollege || c._id?.toString() === crs.selectedCollege?.toString())?.name)
                || crs.selectedCollege?.name
                || '';
            const courseName = crs.selectedCourse || crs.courseName || '';
            const sessionText = crs.session || selectedSession || pdfContent.session || '';

            // ============================================
            // PAGE 1: STUDENT DETAILS
            // ============================================
            drawPageBorders(pdf);
            if (logoBase64) {
                let logoHeight = 22;
                let logoWidth = logoHeight * logoRatio;
                if (logoWidth > 90) { logoWidth = 90; logoHeight = logoWidth / logoRatio; }
                pdf.addImage(logoBase64, 'PNG', (pageWidth - logoWidth) / 2, 16, logoWidth, logoHeight);
            }
            pageTitle('ADMISSION FORM', 46);
            pdf.setFont('times', 'normal');
            pdf.setFontSize(8);
            pdf.text(`Application ID: ${pdfContent.applicationId}    |    Date: ${today}`, pageWidth / 2, 52, { align: 'center' });

            // Passport photo, top right
            imageBox(passportPhoto, pageWidth - 15 - 32, 16, 32, 40, ['Affix', 'Passport Photo']);

            const admissionTypeValue = (crs.admissionType || 'paid') === 'paid'
                ? 'Paid (Studying by paying the course fee by him/her)'
                : 'Scholarship (Student is studying on scholarship money)';
            const referral = pdfContent.referralInfo?.referralCode || pdfContent.referralCode || '';
            const address = (a = {}) => [a.street].filter(Boolean).join(', ');
            const present = cd.presentSameAsPermanent ? (cd.permanentAddress || {}) : (cd.currentAddress || {});
            const kisan = [pd.pmKisanNumber && `PM ${pd.pmKisanNumber}`, pd.cmKisanNumber && `CM ${pd.cmKisanNumber}`].filter(Boolean).join(' / ');

            let y = sectionHeading('COURSE DETAILS', 61);
            y = fieldRow([['Course', courseName, 0.5], ['Institute Name', instituteName, 0.5]], y);
            y = fieldRow([['Stream', crs.stream], ['Session', sessionText], ['Board / University of this course', crs.board]], y);
            y = fieldRow([['Admission Type', admissionTypeValue, 0.68], ['Referral Code', referral || 'None', 0.32]], y);

            y = sectionHeading('PERSONAL DETAILS', y);
            y = fieldRow([['Full Name', pd.fullName, 0.5], ['Father/Husband Name', pd.fathersName, 0.5]], y);
            y = fieldRow([["Mother's Name", pd.mothersName], ['Date of Birth', fmtDate(pd.dateOfBirth)], ['Gender', pd.gender]], y);
            y = fieldRow([['Aadhar Card No.', pd.aadharNumber], ['Category', pd.category || pd.status], ['Nationality', pd.nationality || 'Indian']], y);
            y = fieldRow([
                ['Marital Status', pd.maritalStatus],
                ['Person with Disability', pd.hasDisability ? `Yes${pd.disabilityType ? ` - ${pd.disabilityType}` : ''}${pd.disabilityPercentage ? ` (${pd.disabilityPercentage}%)` : ''}` : 'No'],
                ['Ex-Serviceman', pd.isExServiceman ? `Yes${pd.exServicemanRelation ? ` (${pd.exServicemanRelation === 'Self' ? 'Self' : 'Ward / Dependent'})` : ''}` : 'No'],
            ], y);
            y = fieldRow([['OTR Number', pd.otrNumber || 'Not Available'], ['APAAR ID', pd.apaarId || 'Not Available'], ['PM / CM Kisan No.', kisan || 'Not Applicable']], y);

            y = sectionHeading('CONTACT AND GUARDIAN DETAILS', y);
            y = fieldRow([['Phone Number', cd.primaryPhone, 0.28], ['WhatsApp Number', cd.whatsappNumber, 0.28], ['Email Id', cd.email, 0.44]], y);
            y = fieldRow([['Guardian Name', gd.guardianName], ['Relationship', gd.relationship], ['Guardian Phone', gd.guardianPhone]], y);

            const addressRows = (title, a) => {
                y = sectionHeading(title, y);
                y = fieldRow([['Address Line', address(a), 0.68], ['State', a.state, 0.32]], y);
                y = fieldRow([['City', a.city], ['District', a.district], ['Pin Code', a.pincode], ['Country', a.country || 'India']], y);
            };
            addressRows('PERMANENT ADDRESS', cd.permanentAddress || {});
            addressRows(cd.presentSameAsPermanent ? 'PRESENT ADDRESS (same as permanent address)' : 'PRESENT ADDRESS', present);

            // ============================================
            // PAGE 2: PHOTO, UNDERTAKING AND SIGNATURES
            // ============================================
            pdf.addPage();
            drawPageBorders(pdf);
            pageTitle('UNDERTAKING AND CONSENT', 24);
            pdf.setFont('times', 'normal');
            pdf.setFontSize(8);
            pdf.text(`Application ID: ${pdfContent.applicationId}    |    ${courseName}${instituteName ? `, ${instituteName}` : ''}`, pageWidth / 2, 30, { align: 'center', maxWidth: fullWidth });

            const agentName = u.agentName || pdfContent.agentName || '';
            const viaAgent = !!(u.agentPhotoUrl || u.agentSignatureUrl || agentName || pdfContent.submitterRole === 'agent');
            const photoW = 32;
            const photoH = 40;
            const textW = fullWidth - photoW - 8;

            const signatureBlock = (img, caption, name, date, x, yTop) => {
                const w = 55;
                const h = 16;
                if (img) {
                    let iw = w;
                    let ih = iw / img.ratio;
                    if (ih > h) { ih = h; iw = ih * img.ratio; }
                    pdf.addImage(img.data, 'JPEG', x, yTop + (h - ih), iw, ih);
                }
                pdf.setDrawColor(100, 100, 100);
                pdf.setLineWidth(0.3);
                pdf.line(x, yTop + h + 1, x + w, yTop + h + 1);
                pdf.setFont('times', 'bold');
                pdf.setFontSize(9);
                pdf.text(caption, x, yTop + h + 5);
                pdf.setFont('times', 'normal');
                pdf.setFontSize(8);
                pdf.text(`Name: ${name || '________________'}`, x, yTop + h + 9);
                pdf.text(`Date: ${date || '___ / ___ / 20__'}`, x, yTop + h + 13);
                return yTop + h + 15;
            };

            const undertakingBlock = (heading, lines, photo, photoCaption, photoDate, sig, sigCaption, name, sigDate, yStart) => {
                let yy = sectionHeading(heading, yStart);
                const photoX = pageWidth - 15 - photoW;
                imageBox(photo, photoX, yy - 2, photoW, photoH, ['Photo not', 'taken']);
                pdf.setFont('times', 'normal');
                pdf.setFontSize(7);
                pdf.text(photoCaption, photoX + photoW / 2, yy + photoH + 1.5, { align: 'center' });
                if (photoDate) pdf.text(`Taken on ${photoDate}`, photoX + photoW / 2, yy + photoH + 4.5, { align: 'center' });
                let ty = yy + 2;
                lines.forEach((line) => { ty = wrapText(line, leftColX, ty, textW, 9.5, 4.3) + 1.5; });
                yy = Math.max(ty, yy + photoH + 6) + 2;
                return signatureBlock(sig, sigCaption, name, sigDate, leftColX, yy) + 4;
            };

            let y2 = 38;
            y2 = undertakingBlock(
                "STUDENT'S UNDERTAKING",
                studentUndertaking({ studentName: pd.fullName, fathersName: pd.fathersName, gender: pd.gender, courseName, institutionName: instituteName, session: sessionText, viaAgent }),
                studentSelfie, "Student's photo", fmtDate(u.studentPhotoAt),
                studentSignature, 'Signature of Student', pd.fullName, fmtDate(u.studentAcceptedAt),
                y2,
            );
            if (viaAgent) {
                undertakingBlock(
                    "AGENT'S UNDERTAKING",
                    agentUndertaking({ agentName, studentName: pd.fullName }),
                    agentSelfie, "Agent's photo", fmtDate(u.agentPhotoAt),
                    agentSignature, 'Signature of Agent', agentName, fmtDate(u.agentAcceptedAt),
                    y2,
                );
            } else {
                y2 = sectionHeading('AGENT', y2);
                wrapText(
                    pdfContent.referralInfo?.referralType === 'agent' && referral
                        ? `This form was not filled by an agent. Referral code used: ${referral}.`
                        : 'This admission was not done through an agent.',
                    leftColX, y2, fullWidth,
                );
            }

            // ============================================
            // PAGE 3: PREVIOUS QUALIFICATIONS AND DOCUMENTS
            // ============================================
            pdf.addPage();
            drawPageBorders(pdf);
            pageTitle('PREVIOUS QUALIFICATIONS AND DOCUMENTS', 24);
            let y3 = 34;
            const continuePage = (needed) => {
                if (y3 + needed <= contentBottom) return;
                pdf.addPage();
                drawPageBorders(pdf);
                pageTitle('PREVIOUS QUALIFICATIONS AND DOCUMENTS (continued)', 24);
                y3 = 34;
            };

            const qualifications = [...(pdfContent.academicQualifications || [])]
                .sort((a, b) => QUALIFICATION_LEVELS.indexOf(a.level) - QUALIFICATION_LEVELS.indexOf(b.level));
            const cols = [leftColX + 2, leftColX + 92, leftColX + 120, leftColX + 150];
            const rowH = 5.2;

            if (qualifications.length === 0) {
                y3 = wrapText('No previous qualification was entered on this application.', leftColX, y3, fullWidth) + 4;
            }
            qualifications.forEach((q) => {
                const subjects = q.subjects || [];
                continuePage(26 + subjects.length * rowH);
                const t = qualificationTotals(q);
                const title = [QUALIFICATION_LABELS[q.level] || q.level, q.className, q.stream && String(q.stream).trim()].filter(Boolean).join(' - ');
                pdf.setFillColor(230, 236, 248);
                pdf.rect(leftColX, y3, fullWidth, 7, 'F');
                pdf.setFont('times', 'bold');
                pdf.setFontSize(10);
                pdf.setTextColor(...NAVY);
                pdf.text(title, leftColX + 2, y3 + 4.9);
                pdf.text(`Year of passing: ${q.yearOfPassing || 'N/A'}`, leftColX + fullWidth - 2, y3 + 4.9, { align: 'right' });
                pdf.setTextColor(0, 0, 0);
                y3 += 11;
                pdf.setFont('times', 'normal');
                pdf.setFontSize(8.5);
                const info = [`Board / University: ${q.board || 'N/A'}`, `School / College: ${q.institution || 'N/A'}`, `Roll No.: ${q.rollNumber || 'N/A'}`].join('     ');
                y3 = wrapText(info, leftColX + 2, y3, fullWidth - 4, 8.5, 4) + 1;

                if (subjects.length) {
                    pdf.setFont('times', 'bold');
                    pdf.setFontSize(8.5);
                    pdf.setDrawColor(180, 180, 180);
                    pdf.setLineWidth(0.2);
                    ['Subject', 'Type', 'Full Marks', 'Marks Obtained'].forEach((h, i) => pdf.text(h, cols[i], y3 + 3.6));
                    pdf.line(leftColX, y3 + rowH, leftColX + fullWidth, y3 + rowH);
                    y3 += rowH;
                    pdf.setFont('times', 'normal');
                    subjects.forEach((sub) => {
                        pdf.text(pdf.splitTextToSize(String(sub.name), 86)[0], cols[0], y3 + 3.6);
                        pdf.text(sub.type === 'OPTIONAL' ? 'Optional' : 'Compulsory', cols[1], y3 + 3.6);
                        pdf.text(sub.fullMarks !== undefined && sub.fullMarks !== null && sub.fullMarks !== '' ? String(sub.fullMarks) : '-', cols[2], y3 + 3.6);
                        pdf.text(sub.marksObtained !== undefined && sub.marksObtained !== null && sub.marksObtained !== '' ? String(sub.marksObtained) : '-', cols[3], y3 + 3.6);
                        pdf.line(leftColX, y3 + rowH, leftColX + fullWidth, y3 + rowH);
                        y3 += rowH;
                    });
                }
                pdf.setFont('times', 'bold');
                pdf.setFontSize(8.5);
                pdf.text('Total', cols[0], y3 + 3.6);
                pdf.text(t.full !== null && t.full !== undefined ? String(t.full) : '-', cols[2], y3 + 3.6);
                pdf.text(t.obtained !== null && t.obtained !== undefined ? String(t.obtained) : '-', cols[3], y3 + 3.6);
                y3 += rowH + 1;
                pdf.setFont('times', 'normal');
                const result = [`Percentage: ${t.percentage !== null && t.percentage !== undefined ? `${t.percentage}%` : 'N/A'}`, `Division / Grade: ${q.grade || 'N/A'}`].join('     ');
                pdf.text(result, leftColX + 2, y3 + 3);
                // Link to the uploaded marksheet / certificate of this level
                const proof = (QUALIFICATION_DOCUMENTS[q.level] || []).find(k => docs[k] && !docs[k].url.includes('example.com'));
                if (proof) {
                    pdf.setTextColor(0, 102, 204);
                    pdf.setFont('times', 'bold');
                    pdf.textWithLink('View Marksheet / Certificate', leftColX + fullWidth - 45, y3 + 3, { url: docs[proof].url });
                    pdf.setTextColor(0, 0, 0);
                } else {
                    pdf.setTextColor(150, 150, 150);
                    pdf.text('Marksheet not uploaded', leftColX + fullWidth - 45, y3 + 3);
                    pdf.setTextColor(0, 0, 0);
                }
                y3 += 9;
            });

            // Every uploaded document, with a link
            const documentNames = {
                passport_photo: 'Passport Photo',
                aadhar_card: 'Aadhar Card',
                marksheet_10th: '10th Marksheet',
                tenth_marksheet_certificate: '10th Cert',
                marksheet_12th: '12th Marksheet',
                twelfth_marksheet: '+2 Marksheet',
                twelfth_certificate: '+2 Certificate',
                graduation_marksheet: 'Graduation Marksheet',
                graduation_certificate: 'Graduation Cert',
                pg_marksheet: "Master's Marksheet",
                pg_certificate: "Master's Cert",
                previous_class_marksheet: 'Previous Class Cert',
                higher_qualification_certificate: 'Higher Qualification',
                disability_certificate: 'Disability Cert',
                ex_serviceman_certificate: 'Ex-Serviceman Cert',
                transfer_certificate: 'Transfer Cert',
                caste_certificate: 'Caste Cert',
                income_certificate: 'Income Cert',
                resident_certificate: 'Resident Cert',
            };
            const docEntries = Object.entries(docs);
            continuePage(20);
            y3 = sectionHeading('UPLOADED DOCUMENTS', y3 + 2) + 2;
            if (docEntries.length === 0) {
                wrapText('No documents uploaded', leftColX, y3 + 3, fullWidth, 9);
            } else {
                const docBoxW = (fullWidth - 15) / 4;
                docEntries.forEach(([type, doc], i) => {
                    if (i % 4 === 0 && i > 0) y3 += 15;
                    if (i % 4 === 0) continuePage(15);
                    const x = leftColX + (i % 4) * (docBoxW + 5);
                    pdf.setDrawColor(50, 50, 50);
                    pdf.setLineWidth(0.3);
                    pdf.rect(x, y3, docBoxW, 9);
                    pdf.setFont('times', 'bold');
                    pdf.setFontSize(7.5);
                    pdf.setTextColor(...NAVY);
                    const name = documentNames[type] || type.replace(/_/g, ' ');
                    pdf.text(name.length > 24 ? `${name.substring(0, 22)}…` : name, x + 1, y3 - 1);
                    if (doc.url.includes('example.com')) {
                        pdf.setFont('times', 'normal');
                        pdf.setTextColor(200, 80, 80);
                        pdf.text('Re-upload Needed', x + 2, y3 + 5.8);
                    } else if (doc.url.startsWith('http') || doc.url.startsWith('/')) {
                        pdf.setFontSize(8.5);
                        pdf.setTextColor(0, 102, 204);
                        pdf.textWithLink('View Document', x + 2, y3 + 5.8, { url: doc.url });
                    }
                    pdf.setTextColor(0, 0, 0);
                });
            }

            // ============================================
            // PAGE 4: TERMS, CONDITIONS, & SIGNATURES
            // ============================================
            pdf.addPage();
            drawPageBorders(pdf);

            let page2Y = 25;

            // Page Title
            pdf.setTextColor(25, 42, 86);
            pdf.setFont('times', 'bold');
            pdf.setFontSize(16);
            pdf.text('TERMS AND CONDITIONS', pageWidth / 2, page2Y, { align: 'center' });

            const p2TitleWidth = pdf.getTextWidth('TERMS AND CONDITIONS');
            pdf.setLineWidth(0.5);
            pdf.line((pageWidth - p2TitleWidth)/2, page2Y + 1.5, (pageWidth + p2TitleWidth)/2, page2Y + 1.5);

            page2Y += 15;

            // Terms Content
            pdf.setTextColor(0, 0, 0);
            pdf.setFontSize(10);
            pdf.setFont('times', 'bold');

            const terms = [
                { title: '1. Application Submission:', body: 'I hereby declare that all information provided in this application is true and correct to the best of my knowledge and belief.' },
                { title: '2. Document Verification:', body: 'I understand that all submitted documents will be verified and any false information or tampered documents may result in immediate rejection of the application and cancellation of admission at any stage.' },
                { title: '3. Fee Payment:', body: 'I agree to pay all applicable fees as per the institution\'s fee structure and payment schedule. I understand that failure to pay fees on time may lead to penalties or suspension of my enrollment.' },
                { title: '4. Academic Performance:', body: 'I understand that admission is strictly subject to meeting the minimum academic requirements, availability of seats, and approval from the respective university or board.' },
                { title: '5. Code of Conduct:', body: 'I agree to abide by the institution\'s rules, regulations, and code of conduct during my entire tenure. Any disciplinary violation may result in strict action including rustication.' },
                { title: '6. Data Privacy:', body: 'I consent to the collection, processing, and storage of my personal data for academic, administrative, and compliance purposes by Swagat Odisha and affiliated institutions.' },
                { title: '7. Refund Policy:', body: 'I have read and understand the institution\'s refund policy and agree to the terms and conditions regarding fee refunds in case of cancellation or withdrawal.' },
                { title: '8. Medical Fitness:', body: 'I declare that I am medically fit to pursue the selected course and will provide necessary medical certificates if required by the college authorities.' },
                { title: '9. Dispute Resolution:', body: 'Any disputes arising out of the admission process or during the course of study will be subject to the exclusive jurisdiction of the courts in Odisha.' },
                { title: '10. Regular Course Attendance:', body: 'For regular courses, a minimum of 75% attendance is strictly mandatory. Failure to meet this requirement will result in being barred from attending the examinations.' },
                { title: '11. Correspondent Course Requirements:', body: 'For correspondent courses, it is mandatory to appear in all scheduled exams, practicals, internships, and other applicable assessments in a timely manner. Failure to comply will result in being barred from attending the examinations.' }
            ];

            terms.forEach((term) => {
                // Title
                pdf.setFont('times', 'bold');
                const titleWidth = pdf.getTextWidth(term.title);
                pdf.text(term.title, leftColX, page2Y);

                // Body
                pdf.setFont('times', 'normal');
                const splitBody = pdf.splitTextToSize(term.body, fullWidth - titleWidth - 2);
                pdf.text(splitBody, leftColX + titleWidth + 2, page2Y);

                // Calculate height dynamically based on lines
                const lines = splitBody.length;
                page2Y += (lines * 4.5) + 5; // Reduced spacing to avoid overlap with signatures
            });

            // Declaration Text (to fill extra space before signatures)
            page2Y += 5; // Reduced spacing
            pdf.setFont('times', 'bold');
            pdf.setFontSize(12);
            pdf.text('DECLARATION', leftColX, page2Y);
            page2Y += 5; // Reduced spacing

            pdf.setFontSize(10);
            pdf.setFont('times', 'normal');
            const declarationText = "I have carefully read and understood all the above terms and conditions. I hereby declare that the information provided in this admission form is true and complete to the best of my knowledge and belief. My admission may be cancelled at any stage if it is found to be incorrect. I also undertake to abide by all the rules and regulations of the university and college from time to time.";
            const decLines = pdf.splitTextToSize(declarationText, fullWidth);
            pdf.text(decLines, leftColX, page2Y);

            // Signatures at the bottom
            const bottomY = pageHeight - 35;

            pdf.setFont('times', 'bold');
            pdf.setFontSize(10);

            // Left Signature (shifted right slightly for aesthetics)
            const parentSigX = leftColX + 15;
            pdf.text("Signature of Parent / Guardian", parentSigX + 20, bottomY, { align: 'center' });
            pdf.setLineWidth(0.3);
            pdf.setDrawColor(100, 100, 100);
            pdf.line(parentSigX, bottomY - 5, parentSigX + 40, bottomY - 5);

            // Center Date
            pdf.text("Date: ___ / ___ / 20__", pageWidth / 2, bottomY, { align: 'center' });

            // Right Signature (the student's signature from the form, when given)
            if (studentSignature) {
                let iw = 40;
                let ih = iw / studentSignature.ratio;
                if (ih > 14) { ih = 14; iw = ih * studentSignature.ratio; }
                pdf.addImage(studentSignature.data, 'JPEG', pageWidth - leftColX - 20 - iw / 2, bottomY - 6 - ih, iw, ih);
            }
            pdf.text("Signature of Applicant", pageWidth - leftColX - 20, bottomY, { align: 'center' });
            pdf.line(pageWidth - leftColX - 40, bottomY - 5, pageWidth - leftColX, bottomY - 5);

            const totalPagesCount = pdf.internal.getNumberOfPages();

            // Add footer to all pages
            for (let i = 1; i <= totalPagesCount; i++) {
                pdf.setPage(i);
                addFooter(pdf, i, totalPagesCount, pdfContent, pageWidth, pageHeight);
            }

            // Return to last page
            pdf.setPage(totalPagesCount);

            // Generate PDF blob
            const pdfBlob = pdf.output('blob');
            const url = URL.createObjectURL(pdfBlob);
            setPdfUrl(url);

            // PDF generation should be client-only. Creating draft applications here caused
            // accidental duplicate registrations (PDF generate + submit).
            // Notify parent once.
            if (onPDFGenerated) onPDFGenerated(url);

        } catch (err) {
            console.error('PDF generation error:', err);
            setError('Failed to generate PDF. Please try again.');
        } finally {
            setIsGenerating(false);
        }
    };

    // Form values win when filled in; anything the form doesn't carry comes from the saved application
    const filled = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined));
    const mergeDetails = (saved, form) => ({ ...(saved || {}), ...filled(form) });

    const createPDFContent = (formData, application) => {
        const savedContact = application?.contactDetails || {};
        const formContact = formData?.contactDetails || {};
        const formQualifications = formData?.academicQualifications;
        return {
            applicationId: application?.applicationId || formData?.applicationId || 'DRAFT',
            session: application?.session || formData?.session || selectedSession || '2024-2025',
            generatedDate: new Date().toLocaleDateString('en-US', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }),
            personalDetails: mergeDetails(application?.personalDetails, formData?.personalDetails),
            contactDetails: {
                ...mergeDetails(savedContact, formContact),
                permanentAddress: mergeDetails(savedContact.permanentAddress, formContact.permanentAddress),
                currentAddress: mergeDetails(savedContact.currentAddress, formContact.currentAddress),
            },
            courseDetails: mergeDetails(application?.courseDetails, formData?.courseDetails),
            guardianDetails: mergeDetails(application?.guardianDetails, formData?.guardianDetails),
            academicQualifications: Array.isArray(formQualifications) && formQualifications.length
                ? formQualifications
                : (application?.academicQualifications || []),
            undertaking: mergeDetails(application?.undertaking, formData?.undertaking),
            submitterRole: application?.submitterRole || formData?.submitterRole,
            agentName: application?.submittedBy?.fullName && application?.submitterRole === 'agent' ? application.submittedBy.fullName : '',
            referralInfo: application?.referralInfo || formData?.referralInfo || null,
            documents: application?.documents || formData?.documents || {},
            referralCode: formData?.referralCode || null
        };
    };

    const generateHTMLContent = (content) => {
        return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Student Application - ${content.applicationId}</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { 
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; 
            line-height: 1.4; 
            color: #333; 
            background: #fff;
        }
        .container { max-width: 800px; margin: 0 auto; padding: 20px; }
        .header { 
            text-align: center; 
            border-bottom: 3px solid #6366f1; 
            padding-bottom: 15px; 
            margin-bottom: 25px; 
        }
        .header h1 { color: #6366f1; font-size: 24px; margin-bottom: 5px; }
        .header .subtitle { color: #666; font-size: 14px; }
        .info-grid { 
            display: grid; 
            grid-template-columns: 1fr 1fr; 
            gap: 20px; 
            margin-bottom: 20px; 
        }
        .section { 
            background: #f8fafc; 
            border: 1px solid #e2e8f0; 
            border-radius: 8px; 
            padding: 15px; 
            margin-bottom: 15px; 
        }
        .section-title { 
            color: #6366f1; 
            font-weight: 600; 
            font-size: 16px; 
            margin-bottom: 12px; 
            border-bottom: 1px solid #e2e8f0; 
            padding-bottom: 5px; 
        }
        .field-row { 
            display: flex; 
            margin-bottom: 8px; 
            align-items: flex-start; 
        }
        .field-label { 
            font-weight: 600; 
            color: #4a5568; 
            min-width: 120px; 
            font-size: 13px; 
        }
        .field-value { 
            color: #2d3748; 
            flex: 1; 
            font-size: 13px; 
        }
        .documents-grid { 
            display: grid; 
            grid-template-columns: 1fr 1fr; 
            gap: 8px; 
            margin-top: 10px; 
        }
        .document-item { 
            background: #fff; 
            border: 1px solid #e2e8f0; 
            padding: 8px; 
            border-radius: 4px; 
            font-size: 12px; 
        }
        .document-name { font-weight: 600; color: #4a5568; }
        .document-size { color: #718096; font-size: 11px; }
        .terms-section { 
            background: #fef5e7; 
            border: 1px solid #f6ad55; 
            border-radius: 8px; 
            padding: 15px; 
            margin: 20px 0; 
        }
        .terms-title { 
            color: #c05621; 
            font-weight: 600; 
            margin-bottom: 10px; 
        }
        .terms-content { 
            font-size: 12px; 
            line-height: 1.5; 
            color: #744210; 
        }
        .signature-section { 
            margin-top: 30px; 
            display: flex; 
            justify-content: space-between; 
            border-top: 1px solid #e2e8f0; 
            padding-top: 20px; 
        }
        .signature-box { 
            text-align: center; 
            width: 200px; 
        }
        .signature-line { 
            border-bottom: 1px solid #333; 
            height: 40px; 
            margin-bottom: 5px; 
        }
        .footer { 
            margin-top: 30px; 
            text-align: center; 
            font-size: 11px; 
            color: #718096; 
            border-top: 1px solid #e2e8f0; 
            padding-top: 15px; 
        }
        @media print { 
            body { margin: 0; }
            .container { padding: 15px; }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>SWAGAT ODISHA</h1>
            <div class="subtitle">Student Application Form</div>
            <div class="subtitle">Application ID: ${content.applicationId} | Date: ${content.generatedDate}</div>
        </div>

        <div class="info-grid">
            <div class="section">
                <div class="section-title">Personal Details</div>
                <div class="field-row">
                    <span class="field-label">Full Name:</span>
                    <span class="field-value">${content.personalDetails.fullName || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Date of Birth:</span>
                    <span class="field-value">${content.personalDetails.dateOfBirth || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Gender:</span>
                    <span class="field-value">${content.personalDetails.gender || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Aadhar No:</span>
                    <span class="field-value">${content.personalDetails.aadharNumber || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">OTR Number:</span>
                    <span class="field-value">${content.personalDetails.otrNumber || 'Not Available'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">APAAR ID:</span>
                    <span class="field-value">${content.personalDetails.apaarId || 'Not Available'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Category:</span>
                    <span class="field-value">${content.personalDetails.category || 'N/A'}</span>
                </div>
            </div>

            <div class="section">
                <div class="section-title">Contact Details</div>
                <div class="field-row">
                    <span class="field-label">Email:</span>
                    <span class="field-value">${content.contactDetails.email || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Phone Number:</span>
                    <span class="field-value">${content.contactDetails.primaryPhone || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Address:</span>
                    <span class="field-value">${content.contactDetails.permanentAddress?.street || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">City, State:</span>
                    <span class="field-value">${content.contactDetails.permanentAddress?.city || 'N/A'}, ${content.contactDetails.permanentAddress?.state || 'N/A'} - ${content.contactDetails.permanentAddress?.pincode || 'N/A'}</span>
                </div>
            </div>
        </div>

        <div class="info-grid">
            <div class="section">
                <div class="section-title">Family Details</div>
                <div class="field-row">
                    <span class="field-label">Father's Name:</span>
                    <span class="field-value">${content.personalDetails.fathersName || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Mother's Name:</span>
                    <span class="field-value">${content.personalDetails.mothersName || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Guardian Name:</span>
                    <span class="field-value">${content.guardianDetails.guardianName || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Relationship:</span>
                    <span class="field-value">${content.guardianDetails.relationship || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Guardian Phone:</span>
                    <span class="field-value">${content.guardianDetails.guardianPhone || 'N/A'}</span>
                </div>
            </div>

            <div class="section">
                <div class="section-title">Academic Details</div>
                <div class="field-row">
                    <span class="field-label">Institution Name:</span>
                    <span class="field-value">${content.courseDetails.institutionName || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Course Name:</span>
                    <span class="field-value">${content.courseDetails.courseName || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Stream:</span>
                    <span class="field-value">${content.courseDetails.stream || 'N/A'}</span>
                </div>
                <div class="field-row">
                    <span class="field-label">Admission Type:</span>
                    <span class="field-value">${(content.courseDetails.admissionType || 'paid') === 'paid' ? 'Paid (Studying by paying the course fee by him/her)' : 'Scholarship (Student is studying on scholarship money)'}</span>
                </div>
                ${content.referralCode ? `
                <div class="field-row">
                    <span class="field-label">Referral Code:</span>
                    <span class="field-value">${content.referralCode}</span>
                </div>
                ` : ''}
            </div>
        </div>

        <div class="section">
            <div class="section-title">Uploaded Documents</div>
            <div class="documents-grid">
                ${(() => {
                    const docs = content.documents || {};
                    // If it's an array from the backend
                    if (Array.isArray(docs)) {
                        return docs.map(doc => {
                            const rawUrl = doc.filePath || doc.url || doc.downloadUrl;
                            const url = (rawUrl && !rawUrl.includes('example.com') && rawUrl.startsWith('http')) ? rawUrl : null;
                            const needsReupload = rawUrl && rawUrl.includes('example.com');
                            const name = doc.documentType || doc.fileName || 'Document';
                            const title = (doc.documentType || 'Document').replace(/_/g, ' ').toUpperCase();
                            return `<div class="document-item">
                                <div class="document-name">
                                    ${url ? `<a href="${url}" target="_blank" style="color: #4f46e5; text-decoration: underline;">` : ''}
                                    ${title}
                                    ${url ? `</a>` : ''}
                                    ${needsReupload ? '<span style="color:#dc2626;font-size:10px;"> (Re-upload Needed)</span>' : ''}
                                </div>
                                <div class="document-size">${doc.fileName || doc.name || 'Uploaded'}</div>
                            </div>`;

                        }).join('');
                    } 
                    // If it's an object from form data
                    else {
                        return Object.entries(docs).map(([key, doc]) => {
                            const rawUrl = doc.url || doc.downloadUrl || doc.filePath;
                            const url = (rawUrl && !rawUrl.includes('example.com') && rawUrl.startsWith('http')) ? rawUrl : null;
                            const needsReupload = rawUrl && rawUrl.includes('example.com');
                            const title = key.replace(/_/g, ' ').toUpperCase();
                            return `<div class="document-item">
                                <div class="document-name">
                                    ${url ? `<a href="${url}" target="_blank" style="color: #4f46e5; text-decoration: underline;">` : ''}
                                    ${title}
                                    ${url ? `</a>` : ''}
                                    ${needsReupload ? '<span style="color:#dc2626;font-size:10px;"> (Re-upload Needed)</span>' : ''}
                                </div>
                                <div class="document-size">${doc.name || doc.fileName || 'Uploaded'} ${doc.size ? '(' + (doc.size / 1024).toFixed(1) + ' KB)' : ''}</div>
                            </div>`;
                        }).join('');
                    }
                })()}
            </div>
        </div>

        <div class="terms-section">
            <div class="terms-title">Terms and Conditions</div>
            <div class="terms-content">
                <p><strong>1. Application Submission:</strong> I hereby declare that all information provided in this application is true and correct to the best of my knowledge.</p>
                <p><strong>2. Document Verification:</strong> I understand that all submitted documents will be verified and any false information may result in rejection of the application.</p>
                <p><strong>3. Fee Payment:</strong> I agree to pay all applicable fees as per the institution's fee structure and payment schedule.</p>
                <p><strong>4. Academic Performance:</strong> I understand that admission is subject to meeting the minimum academic requirements and availability of seats.</p>
                <p><strong>5. Code of Conduct:</strong> I agree to abide by the institution's rules, regulations, and code of conduct during my tenure.</p>
                <p><strong>6. Data Privacy:</strong> I consent to the collection, processing, and storage of my personal data for academic and administrative purposes.</p>
                <p><strong>7. Refund Policy:</strong> I understand the institution's refund policy and agree to the terms and conditions regarding fee refunds.</p>
                <p><strong>8. Medical Fitness:</strong> I declare that I am medically fit to pursue the selected course and will provide medical certificates if required.</p>
                <p><strong>9. Dispute Resolution:</strong> Any disputes arising out of the admission process will be subject to the exclusive jurisdiction of the courts in Odisha.</p>
                <p><strong>10. Regular Course Attendance:</strong> For regular courses, 75% attendance is mandatory to attend the examinations.</p>
                <p><strong>11. Correspondent Course Requirements:</strong> For correspondent courses, timely appearance in all exams, practicals, and internships is mandatory to attend the examinations.</p>
            </div>
        </div>

        <div class="signature-section">
            <div class="signature-box">
                <div class="signature-line"></div>
                <div>Student Signature</div>
                <div style="font-size: 11px; color: #666; margin-top: 5px;">Date: _______________</div>
            </div>
            <div class="signature-box">
                <div class="signature-line"></div>
                <div>Parent/Guardian Signature</div>
                <div style="font-size: 11px; color: #666; margin-top: 5px;">Date: _______________</div>
            </div>
        </div>

        <div class="footer">
            <p><strong>Swagat Odisha - Educational Excellence</strong></p>
            <p>This application was generated electronically and is valid without physical signature.</p>
            <p>For any queries, contact: support@swagatodisha.com | Phone: +91-XXX-XXXX-XXXX</p>
        </div>
    </div>
</body>
</html>`;
    };

    const downloadPDF = () => {
        if (pdfUrl) {
            const link = document.createElement('a');
            link.href = pdfUrl;
            link.download = `student-application-${formData.personalDetails.fullName || 'draft'}.pdf`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    };

    const printPDF = () => {
        if (pdfUrl) {
            // For PDF files, we can open in a new tab and let the browser handle printing
            const printWindow = window.open(pdfUrl, '_blank');
            if (printWindow) {
                printWindow.onload = () => {
                    printWindow.print();
                };
            }
        }
    };

    if (hideUI) {
        return null;
    }

    return (
        <div className="space-y-6">
            <div className="text-center mb-8">
                <h3 className="text-2xl font-bold text-gray-900 dark:text-white">Application PDF</h3>
                <p className="text-gray-600 dark:text-gray-300 mt-2">
                    Generate, preview, and download your application as a PDF document.
                </p>
            </div>

            <div className="bg-white dark:bg-[#122048] rounded-lg shadow p-6">
                <div className="flex items-center justify-between mb-6">
                    <div className="flex items-center space-x-3">
                        <DocumentIcon className="w-8 h-8 text-[#0E1A3D]" />
                        <div>
                            <h4 className="text-lg font-semibold text-gray-900 dark:text-white">
                                Student Application
                            </h4>
                            <p className="text-sm text-gray-600 dark:text-gray-300">
                                {formData.personalDetails.fullName || 'Draft Application'}
                            </p>
                        </div>
                    </div>

                    <div className="flex space-x-2">
                        <button
                            onClick={generatePDF}
                            disabled={isGenerating}
                            className="px-4 py-2 bg-[#0E1A3D] text-white rounded-lg hover:bg-[#0A1430] disabled:opacity-50 flex items-center space-x-2"
                        >
                            <DocumentIcon className="w-4 h-4" />
                            <span>{isGenerating ? 'Generating...' : 'Generate PDF'}</span>
                        </button>
                        {onCancel && (
                            <button
                                onClick={onCancel}
                                disabled={isGenerating}
                                className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 disabled:opacity-50 flex items-center space-x-2"
                            >
                                <span>Cancel</span>
                            </button>
                        )}
                    </div>
                </div>

                {error && (
                    <div className="mb-4 p-4 bg-red-100 dark:bg-red-900/20 border border-red-300 dark:border-red-700 rounded-lg">
                        <p className="text-red-700 dark:text-red-400">{error}</p>
                    </div>
                )}

                {pdfUrl && (
                    <div className="space-y-4">
                        <div className="p-4 bg-green-100 dark:bg-green-900/20 border border-green-300 dark:border-green-700 rounded-lg">
                            <p className="text-green-700 dark:text-green-400">
                                ✅ PDF generated successfully! You can now preview, download, or print the PDF file.
                            </p>
                        </div>

                        <div className="flex flex-wrap gap-3">
                            <button
                                onClick={() => window.open(pdfUrl, '_blank')}
                                className="px-4 py-2 bg-[#004D98] text-white rounded-lg hover:bg-[#003B75] flex items-center space-x-2"
                            >
                                <EyeIcon className="w-4 h-4" />
                                <span>Preview</span>
                            </button>

                            <button
                                onClick={downloadPDF}
                                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center space-x-2"
                            >
                                <ArrowDownTrayIcon className="w-4 h-4" />
                                <span>Download</span>
                            </button>

                            <button
                                onClick={printPDF}
                                className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 flex items-center space-x-2"
                            >
                                <PrinterIcon className="w-4 h-4" />
                                <span>Print</span>
                            </button>
                        </div>

                        <div className="mt-4 p-4 bg-gray-100 dark:bg-gray-700 rounded-lg">
                            <h5 className="font-semibold text-gray-900 dark:text-white mb-2">Application Summary:</h5>
                            <div className="grid grid-cols-2 gap-4 text-sm">
                                <div>
                                    <span className="font-medium">Name:</span> {formData.personalDetails.fullName || 'N/A'}
                                </div>
                                <div>
                                    <span className="font-medium">Institution:</span> {formData.courseDetails.institutionName || 'N/A'}
                                </div>
                                <div>
                                    <span className="font-medium">Course:</span> {formData.courseDetails.courseName || 'N/A'}
                                </div>
                                <div>
                                    <span className="font-medium">Email:</span> {formData.contactDetails.email || 'N/A'}
                                </div>
                                <div>
                                    <span className="font-medium">Phone:</span> {formData.contactDetails.phone || 'N/A'}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {!pdfUrl && !isGenerating && (
                    <div className="text-center py-8">
                        <DocumentIcon className="w-16 h-16 text-gray-400 dark:text-gray-300 mx-auto mb-4" />
                        <p className="text-gray-600 dark:text-gray-300">
                            Click "Generate PDF" to create your application document.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ApplicationPDFGenerator;
