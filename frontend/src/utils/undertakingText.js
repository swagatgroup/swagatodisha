// Undertaking wording shared by the application form and page 2 of the application PDF,
// so what the student and agent agree to on screen is exactly what is printed.

const or = (v, fallback) => (v && String(v).trim() ? String(v).trim() : fallback);

const relationWord = (gender) => (gender === 'Female' ? 'daughter' : gender === 'Male' ? 'son' : 'son / daughter');

export const studentUndertaking = ({ studentName, fathersName, gender, courseName, institutionName, session, viaAgent }) => {
    const name = or(studentName, '________________');
    const father = or(fathersName, '________________');
    const course = or(courseName, 'the selected course');
    const institution = or(institutionName, 'the selected institution');
    const sessionText = session ? ` for the session ${session}` : '';
    const lines = [
        `I, ${name}, ${relationWord(gender)} of ${father}, have applied for admission to ${course} at ${institution}${sessionText} through Swagat Odisha (Swagat Group of Institutions).`,
        'I declare that I am taking this admission of my own free will. No person has forced, pressured, threatened or misled me into taking it, and no false promise has been made to me.',
        'I have read and understood the course details, the fees and the terms and conditions of this admission before applying.',
    ];
    if (viaAgent) {
        lines.push('The agent named in this undertaking only helped me complete the admission process smoothly, at my request. The agent did not force me to take this admission.');
    }
    lines.push('The photograph on this page was taken with my consent while filling in this form. I will not later claim that this admission was taken against my wish.');
    return lines;
};

export const agentUndertaking = ({ agentName, studentName }) => {
    const agent = or(agentName, '________________');
    const student = or(studentName, 'the student');
    return [
        `I, ${agent}, an agent working with Swagat Odisha, declare that I helped ${student} with the admission process (guidance, form filling and uploading documents) only to make the process smoother, at the student's request.`,
        'I have not forced, pressured or misled the student or the family, and I have not made any promise that is not part of the official course details. The student has taken this admission willingly.',
        'The photograph on this page was taken with my consent while filling in this form.',
    ];
};

export const PHOTO_CONSENT_TEXT = 'We take a photo of the student for the admission form. It is printed on the undertaking page of the application to confirm that the student is taking this admission willingly. The photo is used only for this application.';
