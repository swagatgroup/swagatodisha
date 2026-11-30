// Previous qualifications (page 3 of the application PDF) and which ones a course needs.
// Keep in sync with backend/config/qualifications.js.

export const QUALIFICATION_LEVELS = ['BELOW_10', 'CLASS_10', 'CLASS_12', 'GRADUATION', 'POST_GRADUATION', 'ABOVE_PG'];

export const QUALIFICATION_LABELS = {
    BELOW_10: 'Other (before Class 10)',
    CLASS_10: 'Class 10',
    CLASS_12: 'Class 12 (+2)',
    GRADUATION: "Bachelor's degree",
    POST_GRADUATION: "Master's degree",
    ABOVE_PG: "Other (after Master's)",
};

// Course admission levels the admin picks on each course
export const ADMISSION_LEVELS = [
    { value: 'SCHOOL', label: 'School (Class 1 to 9)', help: 'No previous qualification required' },
    { value: 'CLASS_10', label: 'Class 10', help: 'Needs the previous class (before Class 10)' },
    { value: 'CLASS_12', label: 'Class 12 (+2), ITI or diploma after Class 10', help: 'Needs Class 10' },
    { value: 'GRADUATION', label: "Bachelor's degree", help: 'Needs Class 10 and Class 12' },
    { value: 'POST_GRADUATION', label: "Master's degree or B.Ed.", help: "Needs Class 10, Class 12 and Bachelor's" },
    { value: 'DOCTORATE', label: "Ph.D. or other study after Master's", help: "Needs Class 10, Class 12, Bachelor's and Master's" },
];

const REQUIRED_QUALIFICATIONS = {
    SCHOOL: [],
    CLASS_10: ['BELOW_10'],
    CLASS_12: ['CLASS_10'],
    GRADUATION: ['CLASS_10', 'CLASS_12'],
    POST_GRADUATION: ['CLASS_10', 'CLASS_12', 'GRADUATION'],
    DOCTORATE: ['CLASS_10', 'CLASS_12', 'GRADUATION', 'POST_GRADUATION'],
};

// Courses without an admission level keep the old rule: Class 10 is required
export const requiredQualifications = (admissionLevel) => REQUIRED_QUALIFICATIONS[admissionLevel] || ['CLASS_10'];

// Upload slots that prove each level; any one of them is enough
export const QUALIFICATION_DOCUMENTS = {
    BELOW_10: ['previous_class_marksheet'],
    CLASS_10: ['tenth_marksheet_certificate', 'marksheet_10th'],
    CLASS_12: ['twelfth_marksheet', 'twelfth_certificate'],
    GRADUATION: ['graduation_marksheet', 'graduation_certificate'],
    POST_GRADUATION: ['pg_marksheet', 'pg_certificate'],
    ABOVE_PG: ['higher_qualification_certificate'],
};

export const ACADEMIC_DOCUMENT_KEYS = Object.values(QUALIFICATION_DOCUMENTS).flat();

export const CLASS_OPTIONS_BELOW_10 = ['Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5', 'Class 6', 'Class 7', 'Class 8', 'Class 9'];
export const OPTIONS_ABOVE_PG = ['M.Phil.', 'Ph.D.', 'Post-Doctoral', 'Post-Graduate Diploma', 'Other'];

export const levelOrder = (level) => QUALIFICATION_LEVELS.indexOf(level);

export const blankQualification = (level) => ({
    level,
    className: '',
    stream: '',
    board: '',
    institution: '',
    rollNumber: '',
    yearOfPassing: '',
    subjects: [],
    totalFullMarks: '',
    totalMarksObtained: '',
    percentage: '',
    grade: '',
});

const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

// Totals: from the subjects when marks are entered there, otherwise the totals typed in
export const qualificationTotals = (q = {}) => {
    const marked = (q.subjects || []).filter((s) => num(s.fullMarks) !== null && num(s.marksObtained) !== null);
    const full = marked.length ? marked.reduce((a, s) => a + num(s.fullMarks), 0) : num(q.totalFullMarks);
    const obtained = marked.length ? marked.reduce((a, s) => a + num(s.marksObtained), 0) : num(q.totalMarksObtained);
    const percentage = full && obtained !== null ? Math.round((obtained / full) * 10000) / 100 : num(q.percentage);
    return { full, obtained, percentage, fromSubjects: marked.length > 0 };
};

// Shape sent to the server: totals filled in, blanks left out
export const serializeQualifications = (list = []) => list
    .filter((q) => q && QUALIFICATION_LEVELS.includes(q.level))
    .sort((a, b) => levelOrder(a.level) - levelOrder(b.level))
    .map((q) => {
        const t = qualificationTotals(q);
        return {
            ...q,
            yearOfPassing: num(q.yearOfPassing) ?? undefined,
            subjects: (q.subjects || []).filter((s) => String(s.name || '').trim()).map((s) => ({
                name: s.name,
                type: s.type === 'OPTIONAL' ? 'OPTIONAL' : 'COMPULSORY',
                fullMarks: num(s.fullMarks) ?? undefined,
                marksObtained: num(s.marksObtained) ?? undefined,
            })),
            totalFullMarks: t.full ?? undefined,
            totalMarksObtained: t.obtained ?? undefined,
            percentage: t.percentage ?? undefined,
        };
    });

// Form-side errors for one entry: { field: message }
export const validateQualification = (q) => {
    const errors = {};
    if (q.level === 'BELOW_10' && !q.className) errors.className = 'Choose the class';
    if (q.level === 'ABOVE_PG' && !String(q.className || '').trim()) errors.className = 'Enter the qualification';
    if (!String(q.board || '').trim()) errors.board = 'Enter the board or university';
    const year = num(q.yearOfPassing);
    if (!year || year < 1950 || year > new Date().getFullYear()) errors.yearOfPassing = 'Enter a valid year of passing';
    const bad = (q.subjects || []).find((s) => num(s.fullMarks) !== null && num(s.marksObtained) !== null && num(s.marksObtained) > num(s.fullMarks));
    if (bad) errors.subjects = `Marks obtained in ${bad.name} are more than the full marks`;
    const t = qualificationTotals(q);
    if (t.percentage === null && !String(q.grade || '').trim()) errors.totals = 'Enter the marks (or the total marks, or the grade / CGPA)';
    if (t.full !== null && t.obtained !== null && t.obtained > t.full) errors.totals = 'Marks obtained are more than the full marks';
    return errors;
};
