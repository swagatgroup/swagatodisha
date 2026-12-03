// Previous qualifications (page 3 of the application PDF) and which ones a course needs.
// Keep in sync with frontend/src/utils/qualifications.js.

// Qualification levels a student can enter, lowest first
const QUALIFICATION_LEVELS = ['BELOW_10', 'CLASS_10', 'CLASS_12', 'GRADUATION', 'POST_GRADUATION', 'ABOVE_PG'];

const QUALIFICATION_LABELS = {
    BELOW_10: 'Other (before Class 10)',
    CLASS_10: 'Class 10',
    CLASS_12: 'Class 12 (+2)',
    GRADUATION: 'Bachelor\'s degree',
    POST_GRADUATION: 'Master\'s degree',
    ABOVE_PG: 'Other (after Master\'s)'
};

// Set on each course by the admin: the level the student is taking admission into
const ADMISSION_LEVELS = ['SCHOOL', 'CLASS_10', 'CLASS_12', 'GRADUATION', 'POST_GRADUATION', 'DOCTORATE'];

// Qualifications the student must enter (and upload) for each admission level
const REQUIRED_QUALIFICATIONS = {
    SCHOOL: [],
    CLASS_10: ['BELOW_10'],
    CLASS_12: ['CLASS_10'],
    GRADUATION: ['CLASS_10', 'CLASS_12'],
    POST_GRADUATION: ['CLASS_10', 'CLASS_12', 'GRADUATION'],
    DOCTORATE: ['CLASS_10', 'CLASS_12', 'GRADUATION', 'POST_GRADUATION']
};

// Courses created before admission levels existed keep the old rule: Class 10 is required
const DEFAULT_REQUIRED_QUALIFICATIONS = ['CLASS_10'];

const requiredQualifications = (admissionLevel) =>
    REQUIRED_QUALIFICATIONS[admissionLevel] || DEFAULT_REQUIRED_QUALIFICATIONS;

// Admission level guessed from a course or stream name, for courses the admin hasn't given a level.
// A course needs only what comes before it: Class 10 asks for the class before, Class 12 asks for Class 10, and so on.
const LEVEL_PATTERNS = [
    ['DOCTORATE', /\b(phd|mphil)\b|doctor/],
    ['POST_GRADUATION', /\bmaster|post ?grad|\bpg\b|\bpgd|\b(ma|msc|mcom|mba|mca|mtech|med|msw|mlibs?|mfc|llm|bed|blibs?)\b/],
    ['GRADUATION', /\bbachelor|graduat|\bdegree|\bug\b|\b(ba|bsc|bcom|bba|bca|btech|bsw|bpharm|llb|gnm|anm|deled|dmlt|dmrt)\b|elementary education|nursing|para ?medical/],
    ['CLASS_12', /higher secondary|senior secondary|\+ ?2|plus ?two|\b12(th)?\b|\bxii\b|intermediate|\bchse\b|\biti\b|polytechnic|diploma in .*(engineering|technology)/],
    ['CLASS_10', /\bsecondary\b|\b10(th)?\b|\bclass x\b|matric|high school/],
    ['SCHOOL', /\bclass ?[1-9]\b|\b[1-9](st|nd|rd|th)\b|primary|middle school|\bnursery\b/]
];
const inferAdmissionLevel = (name) => {
    const text = String(name || '').toLowerCase().replace(/\./g, '');
    if (!text.trim()) return undefined;
    const hit = LEVEL_PATTERNS.find(([, re]) => re.test(text));
    return hit ? hit[0] : undefined;
};

// Level used for an application: a school-level stream ("10th", "12th") decides first (board courses
// offer both), then the level the admin set on the course, then the course name.
const resolveAdmissionLevel = (course, stream) => {
    const fromStream = inferAdmissionLevel(stream);
    if (['SCHOOL', 'CLASS_10', 'CLASS_12'].includes(fromStream)) return fromStream;
    return course?.admissionLevel || inferAdmissionLevel(course?.courseName) || fromStream;
};

// Upload slots that prove each level; any one of them is enough
const QUALIFICATION_DOCUMENTS = {
    BELOW_10: ['previous_class_marksheet'],
    CLASS_10: ['tenth_marksheet_certificate', 'marksheet_10th'],
    CLASS_12: ['twelfth_marksheet', 'twelfth_certificate'],
    GRADUATION: ['graduation_marksheet', 'graduation_certificate'],
    POST_GRADUATION: ['pg_marksheet', 'pg_certificate'],
    ABOVE_PG: ['higher_qualification_certificate']
};

// Starting catalogue the admin can change in Website Management > Academic Subjects
const DEFAULT_CATALOG = {
    boards: [
        'BSE Odisha', 'CBSE', 'CHSE Odisha', 'Council of Sanskrit Education, Odisha', 'ICSE / ISC',
        'NIOS', 'Odisha State Open School', 'Berhampur University', 'Fakir Mohan University',
        'Odisha State Open University', 'Sambalpur University', 'Utkal University'
    ],
    streams: [
        {
            level: 'CLASS_10', name: 'General',
            subjects: [
                ['English', 'COMPULSORY'], ['Geography', 'COMPULSORY'], ['History', 'COMPULSORY'],
                ['Mathematics', 'COMPULSORY'], ['MIL (Odia)', 'COMPULSORY'], ['Science', 'COMPULSORY'],
                ['Third Language (Hindi / Sanskrit)', 'COMPULSORY']
            ]
        },
        {
            level: 'CLASS_12', name: 'Science',
            subjects: [
                ['Biology', 'OPTIONAL'], ['Chemistry', 'COMPULSORY'], ['English', 'COMPULSORY'],
                ['Information Technology', 'OPTIONAL'], ['Mathematics', 'OPTIONAL'], ['MIL (Odia)', 'COMPULSORY'],
                ['Physical Education', 'OPTIONAL'], ['Physics', 'COMPULSORY']
            ]
        },
        {
            level: 'CLASS_12', name: 'Commerce',
            subjects: [
                ['Accountancy', 'COMPULSORY'], ['Business Economics', 'COMPULSORY'],
                ['Business Mathematics & Statistics', 'OPTIONAL'], ['Business Studies & Management', 'COMPULSORY'],
                ['English', 'COMPULSORY'], ['Information Technology', 'OPTIONAL'], ['MIL (Odia)', 'COMPULSORY']
            ]
        },
        {
            level: 'CLASS_12', name: 'Arts',
            subjects: [
                ['Economics', 'OPTIONAL'], ['Education', 'OPTIONAL'], ['English', 'COMPULSORY'],
                ['Geography', 'OPTIONAL'], ['History', 'OPTIONAL'], ['Logic', 'OPTIONAL'],
                ['MIL (Odia)', 'COMPULSORY'], ['Odia', 'OPTIONAL'], ['Political Science', 'OPTIONAL'],
                ['Psychology', 'OPTIONAL'], ['Sociology', 'OPTIONAL']
            ]
        },
        {
            level: 'GRADUATION', name: 'B.A.',
            subjects: [
                ['Economics', 'OPTIONAL'], ['Education', 'OPTIONAL'], ['English', 'OPTIONAL'],
                ['Geography', 'OPTIONAL'], ['History', 'OPTIONAL'], ['Odia', 'OPTIONAL'],
                ['Political Science', 'OPTIONAL'], ['Sociology', 'OPTIONAL']
            ]
        },
        {
            level: 'GRADUATION', name: 'B.Sc.',
            subjects: [
                ['Botany', 'OPTIONAL'], ['Chemistry', 'OPTIONAL'], ['Mathematics', 'OPTIONAL'],
                ['Physics', 'OPTIONAL'], ['Zoology', 'OPTIONAL']
            ]
        },
        {
            level: 'GRADUATION', name: 'B.Com.',
            subjects: [['Accounting', 'OPTIONAL'], ['Finance', 'OPTIONAL'], ['Management', 'OPTIONAL']]
        },
        { level: 'POST_GRADUATION', name: 'M.A.', subjects: [] },
        { level: 'POST_GRADUATION', name: 'M.Sc.', subjects: [] },
        { level: 'POST_GRADUATION', name: 'M.Com.', subjects: [] }
    ]
};

module.exports = {
    QUALIFICATION_LEVELS,
    QUALIFICATION_LABELS,
    ADMISSION_LEVELS,
    REQUIRED_QUALIFICATIONS,
    DEFAULT_REQUIRED_QUALIFICATIONS,
    requiredQualifications,
    inferAdmissionLevel,
    resolveAdmissionLevel,
    QUALIFICATION_DOCUMENTS,
    DEFAULT_CATALOG
};
