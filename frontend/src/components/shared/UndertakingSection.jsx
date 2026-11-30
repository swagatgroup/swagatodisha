import { lazy, Suspense, useEffect, useState } from 'react';
import Modal from '../site/Modal';
import SignaturePad from './SignaturePad';
import api from '../../utils/api';
import { showErrorToast } from '../../utils/sweetAlert';
import { studentUndertaking, agentUndertaking, PHOTO_CONSENT_TEXT } from '../../utils/undertakingText';

const FaceCameraModal = lazy(() => import('../face/FaceCameraModal'));

// Uploads a photo or signature and returns its URL (null on failure)
export const uploadUndertakingImage = async (blob, documentType) => {
    const form = new FormData();
    form.append('files', blob, `${documentType}.${blob.type === 'image/png' ? 'png' : 'jpg'}`);
    form.append('documentType', documentType);
    try {
        const res = await api.post('/api/files/upload-multiple', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 });
        const uploaded = Array.isArray(res.data.data) ? res.data.data[0] : res.data.data;
        return uploaded?.downloadUrl || uploaded?.filePath || null;
    } catch (err) {
        console.error('Undertaking upload failed:', err);
        return null;
    }
};

// Who must complete which part (same rule as the server's submit check)
export const undertakingRules = ({ userRole, referralMode }) => ({
    studentRequired: userRole === 'agent' || (userRole === 'student' && !referralMode),
    agentRequired: userRole === 'agent',
    showAgent: userRole === 'agent',
});

// Returns { field: message } for the form's error list
export const validateUndertaking = (u = {}, rules) => {
    const errors = {};
    if (rules.studentRequired) {
        if (!u.studentPhotoUrl) errors['undertaking.studentPhotoUrl'] = "Take the student's photo";
        if (!u.studentSignatureUrl) errors['undertaking.studentSignatureUrl'] = "Add the student's signature";
        if (!u.studentAcceptedAt) errors['undertaking.studentAcceptedAt'] = 'The student must agree to the undertaking';
    }
    if (rules.agentRequired) {
        if (!u.agentPhotoUrl) errors['undertaking.agentPhotoUrl'] = 'Take your photo (agent)';
        if (!u.agentSignatureUrl) errors['undertaking.agentSignatureUrl'] = 'Add your signature (agent)';
        if (!u.agentAcceptedAt) errors['undertaking.agentAcceptedAt'] = 'Agree to the agent undertaking';
    }
    return errors;
};

const Err = ({ msg }) => (msg ? <p className="mt-1 text-sm text-red-500">{msg}</p> : null);

const PhotoBox = ({ label, url, onTake, disabled, error }) => (
    <div>
        <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">{label}</p>
        <div className="flex flex-wrap items-end gap-3">
            <div className="flex h-36 w-28 items-center justify-center overflow-hidden rounded border border-gray-300 bg-gray-50 dark:border-gray-600 dark:bg-[#0A1430]">
                {url ? <img src={url} alt={label} className="h-full w-full object-cover" /> : <span className="px-2 text-center text-xs text-gray-500">No photo yet</span>}
            </div>
            {!disabled && (
                <button type="button" onClick={onTake} className="min-h-10 rounded-full bg-[#0E1A3D] px-4 text-sm font-semibold text-white hover:bg-[#0A1430]">
                    {url ? 'Retake photo' : 'Take photo'}
                </button>
            )}
        </div>
        <Err msg={error} />
    </div>
);

const UndertakingSection = ({
    number,
    undertaking = {},
    onChange,
    userRole,
    referralMode,
    agentName,
    studentInfo,
    errors = {},
    disabled = false,
    promptForPhoto = false,
}) => {
    const rules = undertakingRules({ userRole, referralMode });
    const [camera, setCamera] = useState(null); // 'student' | 'agent'
    const [consentOpen, setConsentOpen] = useState(false);
    const isOwn = userRole === 'student' && !referralMode;

    // First visit to the form: ask the student for their photo, with consent
    useEffect(() => {
        if (promptForPhoto && !disabled && !undertaking.studentPhotoUrl) setConsentOpen(true);
        // only when the form first becomes ready
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [promptForPhoto]);

    const capture = async ({ blob }) => {
        if (!blob) return { ok: false, message: 'Could not take the photo. Please try again.' };
        const who = camera;
        const url = await uploadUndertakingImage(blob, `${who}_selfie`);
        if (!url) return { ok: false, message: 'Could not save the photo. Check your internet and try again.' };
        onChange({ [`${who}PhotoUrl`]: url, [`${who}PhotoAt`]: new Date().toISOString() });
        return { ok: true };
    };

    const saveSignature = (who) => async (blob) => {
        const url = await uploadUndertakingImage(blob, `${who}_signature`);
        if (!url) {
            showErrorToast('Could not save the signature. Check your internet and try again.');
            return false;
        }
        onChange({ [`${who}SignatureUrl`]: url });
        return true;
    };

    const studentLines = studentUndertaking({ ...studentInfo, viaAgent: rules.showAgent });
    const agentLines = agentUndertaking({ agentName, studentName: studentInfo?.studentName });

    return (
        <div className="space-y-6">
            <div className="border-b border-gray-200 pb-4 dark:border-gray-700">
                <h3 className="flex items-center text-xl font-semibold text-gray-900 dark:text-white">
                    <span className="mr-3 flex h-8 w-8 items-center justify-center rounded-full bg-[#D0E9FB] text-sm font-bold text-[#0E1A3D] dark:bg-[#122048] dark:text-[#C084FC]">{number}</span>
                    Photo &amp; Undertaking
                </h3>
                <p className="mt-1 text-gray-600 dark:text-gray-300">
                    A photo and signature that confirm the admission is taken willingly. They are printed on page 2 of the application.
                </p>
            </div>

            {/* Student */}
            <div className="space-y-4 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                <h4 className="font-semibold text-gray-900 dark:text-white">{isOwn ? 'Your undertaking' : "Student's undertaking"}{!rules.studentRequired && <span className="ml-2 text-xs font-normal text-gray-500">(optional when filled by staff)</span>}</h4>
                <div className="space-y-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-700 dark:bg-[#0A1430] dark:text-gray-200">
                    {studentLines.map((line) => <p key={line}>{line}</p>)}
                </div>
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                    <PhotoBox label={isOwn ? 'Your photo' : "Student's photo"} url={undertaking.studentPhotoUrl} disabled={disabled}
                        onTake={() => (isOwn ? setConsentOpen(true) : setCamera('student'))} error={errors['undertaking.studentPhotoUrl']} />
                    <div>
                        <SignaturePad label={isOwn ? 'Your signature' : "Student's signature"} value={undertaking.studentSignatureUrl} onSave={saveSignature('student')} disabled={disabled} />
                        <Err msg={errors['undertaking.studentSignatureUrl']} />
                    </div>
                </div>
                <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                    <input type="checkbox" className="mt-1 h-4 w-4" disabled={disabled}
                        checked={!!undertaking.studentAcceptedAt}
                        onChange={(e) => onChange({ studentAcceptedAt: e.target.checked ? new Date().toISOString() : '' })} />
                    <span>{isOwn ? 'I have read this undertaking and I agree to it.' : 'The student has read this undertaking and agrees to it.'}</span>
                </label>
                <Err msg={errors['undertaking.studentAcceptedAt']} />
            </div>

            {/* Agent */}
            {rules.showAgent && (
                <div className="space-y-4 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
                    <h4 className="font-semibold text-gray-900 dark:text-white">Agent's undertaking</h4>
                    <div className="space-y-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-700 dark:bg-[#0A1430] dark:text-gray-200">
                        {agentLines.map((line) => <p key={line}>{line}</p>)}
                    </div>
                    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                        <PhotoBox label="Your photo (agent)" url={undertaking.agentPhotoUrl} disabled={disabled} onTake={() => setCamera('agent')} error={errors['undertaking.agentPhotoUrl']} />
                        <div>
                            <SignaturePad label="Your signature (agent)" value={undertaking.agentSignatureUrl} onSave={saveSignature('agent')} disabled={disabled} />
                            <Err msg={errors['undertaking.agentSignatureUrl']} />
                        </div>
                    </div>
                    <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                        <input type="checkbox" className="mt-1 h-4 w-4" disabled={disabled}
                            checked={!!undertaking.agentAcceptedAt}
                            onChange={(e) => onChange({ agentAcceptedAt: e.target.checked ? new Date().toISOString() : '' })} />
                        <span>I have read this undertaking and I agree to it.</span>
                    </label>
                    <Err msg={errors['undertaking.agentAcceptedAt']} />
                </div>
            )}

            <Modal open={consentOpen} onClose={() => setConsentOpen(false)} closeLabel="Later" title="Your photo for the admission form" size="sm">
                <p className="text-sm text-gray-700 dark:text-gray-200">{PHOTO_CONSENT_TEXT}</p>
                <p className="mt-3 text-sm text-gray-700 dark:text-gray-200">When you continue, your camera opens and the photo is taken as soon as your face is clear.</p>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
                    <button type="button" onClick={() => { setConsentOpen(false); setCamera('student'); }}
                        className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#0E1A3D] px-6 text-sm font-semibold text-white hover:bg-[#0A1430]">
                        I agree, take my photo
                    </button>
                    <button type="button" onClick={() => setConsentOpen(false)}
                        className="inline-flex min-h-11 items-center justify-center rounded-full border border-gray-300 px-6 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-white/5">
                        Later
                    </button>
                </div>
            </Modal>

            <Suspense fallback={null}>
                {camera && (
                    <FaceCameraModal
                        open={!!camera}
                        onClose={() => setCamera(null)}
                        title={camera === 'agent' ? 'Your photo (agent)' : isOwn ? 'Your photo' : "Student's photo"}
                        description="Look at the camera in good light. The photo is taken as soon as the face is clear."
                        onCapture={capture}
                        onDone={() => setCamera(null)}
                        successText="Photo saved"
                    />
                )}
            </Suspense>
        </div>
    );
};

export default UndertakingSection;
