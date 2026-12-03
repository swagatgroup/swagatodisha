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

// Admission level guessed from a course or stream name, for courses the admin hasn't given a level.
// A course needs only what comes before it: Class 10 asks for the class before, Class 12 asks for Class 10, and so on.
const LEVEL_PATTERNS = [
    ['DOCTORATE', /\b(phd|mphil)\b|doctor/],
    ['POST_GRADUATION', /\bmaster|post ?grad|\bpg\b|\bpgd|\b(ma|msc|mcom|mba|mca|mtech|med|msw|mlibs?|mfc|llm|bed|blibs?)\b/],
    ['GRADUATION', /\bbachelor|graduat|\bdegree|\bug\b|\b(ba|bsc|bcom|bba|bca|btech|bsw|bpharm|llb|gnm|anm|deled|dmlt|dmrt)\b|elementary education|nursing|para ?medical/],
    ['CLASS_12', /higher secondary|senior secondary|\+ ?2|plus ?two|\b12(th)?\b|\bxii\b|intermediate|\bchse\b|\biti\b|polytechnic|diploma in .*(engineering|technology)/],
    ['CLASS_10', /\bsecondary\b|\b10(th)?\b|\bclass x\b|matric|high school/],
    ['SCHOOL', /\bclass ?[1-9]\b|\b[1-9](st|nd|rd|th)\b|primary|middle school|\bnursery\b/],
];
export const inferAdmissionLevel = (name) => {
    const text = String(name || '').toLowerCase().replace(/\./g, '');
    if (!text.trim()) return undefined;
    const hit = LEVEL_PATTERNS.find(([, re]) => re.test(text));
    return hit ? hit[0] : undefined;
};

// Level used for an application: a school-level stream ("10th", "12th") decides first (board courses
// offer both), then the level the admin set on the course, then the course name.
export const resolveAdmissionLevel = (course, stream) => {
    const fromStream = inferAdmissionLevel(stream);
    if (['SCHOOL', 'CLASS_10', 'CLASS_12'].includes(fromStream)) return fromStream;
    return course?.admissionLevel || inferAdmissionLevel(course?.courseName) || fromStream;
};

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
