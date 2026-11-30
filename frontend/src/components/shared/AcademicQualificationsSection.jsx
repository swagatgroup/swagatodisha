import { useEffect, useId, useState } from 'react';
import {
    QUALIFICATION_LEVELS, QUALIFICATION_LABELS, CLASS_OPTIONS_BELOW_10, OPTIONS_ABOVE_PG,
    requiredQualifications, blankQualification, qualificationTotals, levelOrder,
} from '../../utils/qualifications';

const input = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white';
const label = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2';
const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
const Err = ({ msg }) => (msg ? <p className="mt-1 text-sm text-red-500">{msg}</p> : null);

const OTHER = '__other__';

// One qualification (Class 10, Class 12, ...): board, school, year, subjects with marks
const QualificationCard = ({ q, index, required, catalog, onUpdate, onRemove, errors, disabled }) => {
    const listId = useId();
    const [newSubject, setNewSubject] = useState('');
    const streams = (catalog.streams || []).filter((s) => s.level === q.level && s.isActive !== false);
    // Saved values come back uppercase, so match the catalogue without case
    const stream = streams.find((s) => s.name.toLowerCase() === String(q.stream || '').trim().toLowerCase());
    const catalogSubjects = [...(stream?.subjects || [])].sort((a, b) => byName(a.name, b.name));
    const taken = q.subjects || [];
    const isTaken = (name) => taken.some((s) => s.name.toLowerCase() === name.toLowerCase());
    const optionalLeft = catalogSubjects.filter((s) => s.type === 'OPTIONAL' && !isTaken(s.name));
    const streamIsOther = q.stream && !stream;
    const t = qualificationTotals(q);
    const err = (field) => errors[`academic.${index}.${field}`];

    const set = (patch) => onUpdate(index, { ...q, ...patch });
    const setSubjects = (subjects) => set({ subjects: [...subjects].sort((a, b) => byName(a.name, b.name)) });

    const chooseStream = (value) => {
        if (value === OTHER) return set({ stream: ' ', subjects: [] });
        const picked = streams.find((s) => s.name === value);
        // Compulsory subjects are added straight away; optional ones are added by the student
        const subjects = (picked?.subjects || []).filter((s) => s.type !== 'OPTIONAL')
            .map((s) => ({ name: s.name, type: 'COMPULSORY', fullMarks: '', marksObtained: '' }));
        set({ stream: value, subjects: subjects.sort((a, b) => byName(a.name, b.name)) });
    };

    const updateSubject = (name, patch) => setSubjects(taken.map((s) => (s.name === name ? { ...s, ...patch } : s)));
    const addSubject = (name, type = 'OPTIONAL') => {
        const clean = name.replace(/\s+/g, ' ').trim();
        if (!clean || isTaken(clean)) return;
        setSubjects([...taken, { name: clean, type, fullMarks: '', marksObtained: '' }]);
    };
    const removeSubject = (name) => setSubjects(taken.filter((s) => s.name !== name));

    // Only one stream for this level (e.g. Class 10): pick it so its subjects show straight away
    useEffect(() => {
        if (!disabled && streams.length === 1 && !q.stream && !taken.length) chooseStream(streams[0].name);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [streams.length, q.stream, disabled]);

    return (
        <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold text-gray-900 dark:text-white">
                    {QUALIFICATION_LABELS[q.level]}
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${required ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'}`}>
                        {required ? 'Required' : 'Optional'}
                    </span>
                </h4>
                {!required && !disabled && (
                    <button type="button" onClick={() => onRemove(index)} className="text-sm font-semibold text-red-600 hover:underline">Remove</button>
                )}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {q.level === 'BELOW_10' && (
                    <div>
                        <label className={label}>Class passed *</label>
                        <select value={q.className || ''} onChange={(e) => set({ className: e.target.value })} className={input}>
                            <option value="">Select class</option>
                            {CLASS_OPTIONS_BELOW_10.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <Err msg={err('className')} />
                    </div>
                )}
                {q.level === 'ABOVE_PG' && (
                    <div>
                        <label className={label}>Qualification *</label>
                        <input list={`${listId}-higher`} value={q.className || ''} onChange={(e) => set({ className: e.target.value.toUpperCase() })} className={input} placeholder="e.g. Ph.D." />
                        <datalist id={`${listId}-higher`}>{OPTIONS_ABOVE_PG.map((o) => <option key={o} value={o} />)}</datalist>
                        <Err msg={err('className')} />
                    </div>
                )}
                {streams.length > 0 && (
                    <div>
                        <label className={label}>{['GRADUATION', 'POST_GRADUATION'].includes(q.level) ? 'Degree / stream' : 'Stream'}</label>
                        <select value={streamIsOther ? OTHER : (stream?.name || '')} onChange={(e) => chooseStream(e.target.value)} className={input}>
                            <option value="">Select</option>
                            {streams.map((s) => <option key={s._id || s.name} value={s.name}>{s.name}</option>)}
                            <option value={OTHER}>Other</option>
                        </select>
                        {streamIsOther && (
                            <input value={q.stream.trim()} onChange={(e) => set({ stream: e.target.value.toUpperCase() || ' ' })} className={`${input} mt-2`} placeholder="Type the stream or degree" />
                        )}
                    </div>
                )}
                {streams.length === 0 && ['GRADUATION', 'POST_GRADUATION', 'CLASS_12'].includes(q.level) && (
                    <div>
                        <label className={label}>Degree / stream</label>
                        <input value={q.stream || ''} onChange={(e) => set({ stream: e.target.value.toUpperCase() })} className={input} />
                    </div>
                )}
                <div>
                    <label className={label}>Board / University *</label>
                    <input list={`${listId}-boards`} value={q.board || ''} onChange={(e) => set({ board: e.target.value })} className={input} placeholder="e.g. BSE Odisha" />
                    <datalist id={`${listId}-boards`}>{(catalog.boards || []).map((b) => <option key={b} value={b} />)}</datalist>
                    <Err msg={err('board')} />
                </div>
                <div>
                    <label className={label}>School / College</label>
                    <input value={q.institution || ''} onChange={(e) => set({ institution: e.target.value.toUpperCase() })} className={input} style={{ textTransform: 'uppercase' }} />
                </div>
                <div>
                    <label className={label}>Roll number</label>
                    <input value={q.rollNumber || ''} onChange={(e) => set({ rollNumber: e.target.value.toUpperCase().slice(0, 30) })} className={input} />
                </div>
                <div>
                    <label className={label}>Year of passing *</label>
                    <input inputMode="numeric" value={q.yearOfPassing || ''} onChange={(e) => set({ yearOfPassing: e.target.value.replace(/\D/g, '').slice(0, 4) })} className={input} placeholder="YYYY" />
                    <Err msg={err('yearOfPassing')} />
                </div>
            </div>

            {/* Subjects and marks */}
            <div className="mt-5">
                <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Subjects and marks</p>
                {taken.length > 0 && (
                    <div className="overflow-x-auto">
                        <table className="min-w-full text-left text-sm">
                            <thead className="text-xs uppercase text-gray-500 dark:text-gray-400">
                                <tr><th className="py-2 pr-3">Subject</th><th className="py-2 pr-3">Full marks</th><th className="py-2 pr-3">Marks obtained</th><th className="py-2" /></tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                                {taken.map((s) => (
                                    <tr key={s.name}>
                                        <td className="py-2 pr-3 text-gray-900 dark:text-gray-100">
                                            {s.name}
                                            <span className="ml-2 text-xs text-gray-500">{s.type === 'OPTIONAL' ? 'Optional' : 'Compulsory'}</span>
                                        </td>
                                        <td className="py-2 pr-3"><input inputMode="numeric" aria-label={`${s.name} full marks`} value={s.fullMarks ?? ''} onChange={(e) => updateSubject(s.name, { fullMarks: e.target.value.replace(/[^\d.]/g, '').slice(0, 6) })} className={`${input} w-24`} /></td>
                                        <td className="py-2 pr-3"><input inputMode="numeric" aria-label={`${s.name} marks obtained`} value={s.marksObtained ?? ''} onChange={(e) => updateSubject(s.name, { marksObtained: e.target.value.replace(/[^\d.]/g, '').slice(0, 6) })} className={`${input} w-24`} /></td>
                                        <td className="py-2">{!disabled && <button type="button" onClick={() => removeSubject(s.name)} className="text-xs font-semibold text-red-600 hover:underline">Remove</button>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                {optionalLeft.length > 0 && !disabled && (
                    <div className="mt-3">
                        <p className="mb-1 text-xs text-gray-500 dark:text-gray-400">Optional subjects: tap the ones you took</p>
                        <div className="flex flex-wrap gap-2">
                            {optionalLeft.map((s) => (
                                <button key={s.name} type="button" onClick={() => addSubject(s.name, 'OPTIONAL')} className="rounded-full border border-[#0E1A3D]/30 px-3 py-1 text-xs font-semibold text-[#0E1A3D] hover:bg-[#D0E9FB] dark:border-white/20 dark:text-[#BEC6F5]">
                                    + {s.name}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {!disabled && (
                    <div className="mt-3 flex max-w-md gap-2">
                        <input value={newSubject} onChange={(e) => setNewSubject(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSubject(newSubject); setNewSubject(''); } }} className={input} placeholder="Another subject, if not listed" />
                        <button type="button" onClick={() => { addSubject(newSubject); setNewSubject(''); }} className="shrink-0 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-gray-700 dark:border-gray-600 dark:text-gray-200">Add</button>
                    </div>
                )}
                <Err msg={err('subjects')} />
            </div>

            {/* Totals */}
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-4">
                <div>
                    <label className={label}>Total full marks</label>
                    {t.fromSubjects ? <p className="py-2 font-semibold text-gray-900 dark:text-white">{t.full}</p> : (
                        <input inputMode="numeric" value={q.totalFullMarks ?? ''} onChange={(e) => set({ totalFullMarks: e.target.value.replace(/[^\d.]/g, '').slice(0, 6) })} className={input} />
                    )}
                </div>
                <div>
                    <label className={label}>Total marks obtained</label>
                    {t.fromSubjects ? <p className="py-2 font-semibold text-gray-900 dark:text-white">{t.obtained}</p> : (
                        <input inputMode="numeric" value={q.totalMarksObtained ?? ''} onChange={(e) => set({ totalMarksObtained: e.target.value.replace(/[^\d.]/g, '').slice(0, 6) })} className={input} />
                    )}
                </div>
                <div>
                    <label className={label}>Percentage</label>
                    <p className="py-2 font-semibold text-gray-900 dark:text-white">{t.percentage !== null && t.percentage !== undefined ? `${t.percentage}%` : '—'}</p>
                </div>
                <div>
                    <label className={label}>Division / Grade / CGPA</label>
                    <input value={q.grade || ''} onChange={(e) => set({ grade: e.target.value.toUpperCase().slice(0, 30) })} className={input} placeholder="e.g. First Division" />
                </div>
            </div>
            <Err msg={err('totals')} />
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">Upload the marksheet or certificate for this qualification in Document Upload below.</p>
        </div>
    );
};

const AcademicQualificationsSection = ({ number, qualifications = [], onChange, catalog = {}, admissionLevel, courseChosen, errors = {}, disabled = false }) => {
    const required = requiredQualifications(admissionLevel);
    const [toAdd, setToAdd] = useState('');

    // Make sure there is an entry for every qualification the course needs
    useEffect(() => {
        if (disabled || !courseChosen) return;
        const missing = required.filter((level) => !qualifications.some((q) => q.level === level));
        if (missing.length) onChange([...qualifications, ...missing.map(blankQualification)]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [required.join(','), courseChosen, disabled]);

    const update = (index, next) => onChange(qualifications.map((q, i) => (i === index ? next : q)));
    const remove = (index) => onChange(qualifications.filter((_, i) => i !== index));
    const ordered = qualifications.map((q, index) => ({ q, index })).sort((a, b) => levelOrder(a.q.level) - levelOrder(b.q.level));
    // The first entry of each required level is the required one; extra entries can be removed
    const firstOfLevel = new Set();

    return (
        <div className="space-y-6">
            <div className="border-b border-gray-200 pb-4 dark:border-gray-700">
                <h3 className="flex items-center text-xl font-semibold text-gray-900 dark:text-white">
                    <span className="mr-3 flex h-8 w-8 items-center justify-center rounded-full bg-[#D0E9FB] text-sm font-bold text-[#0E1A3D] dark:bg-[#122048] dark:text-[#C084FC]">{number}</span>
                    Previous Qualifications
                </h3>
                <p className="mt-1 text-gray-600 dark:text-gray-300">
                    {!courseChosen
                        ? 'Choose the course first. We then show the qualifications it needs.'
                        : required.length
                            ? `This course needs: ${required.map((l) => QUALIFICATION_LABELS[l]).join(', ')}. Enter the subject-wise marks from your marksheet.`
                            : 'No previous qualification is required for this course. You can still add one.'}
                </p>
            </div>

            {ordered.map(({ q, index }) => {
                const isRequired = required.includes(q.level) && !firstOfLevel.has(q.level);
                firstOfLevel.add(q.level);
                return (
                    <QualificationCard key={index} q={q} index={index} required={isRequired} catalog={catalog}
                        onUpdate={update} onRemove={remove} errors={errors} disabled={disabled} />
                );
            })}
            {errors['academic.required'] && <p className="text-sm text-red-500">{errors['academic.required']}</p>}

            {!disabled && (
                <div className="flex max-w-lg flex-wrap items-end gap-2">
                    <div className="flex-1">
                        <label className={label}>Add another qualification</label>
                        <select value={toAdd} onChange={(e) => setToAdd(e.target.value)} className={input}>
                            <option value="">Select</option>
                            {QUALIFICATION_LEVELS.map((l) => <option key={l} value={l}>{QUALIFICATION_LABELS[l]}</option>)}
                        </select>
                    </div>
                    <button type="button" disabled={!toAdd} onClick={() => { onChange([...qualifications, blankQualification(toAdd)]); setToAdd(''); }}
                        className="min-h-10 rounded-lg bg-[#0E1A3D] px-4 text-sm font-semibold text-white hover:bg-[#0A1430] disabled:opacity-50">
                        Add
                    </button>
                </div>
            )}
        </div>
    );
};

export default AcademicQualificationsSection;
