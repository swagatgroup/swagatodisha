import { useEffect, useState } from 'react';
import Swal from 'sweetalert2';
import api from '../../utils/api';
import { QUALIFICATION_LEVELS, QUALIFICATION_LABELS } from '../../utils/qualifications';

const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-[#0E1A3D] dark:border-gray-600 dark:bg-gray-700 dark:text-white';
const card = 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-[#122048]';

// Website Management > Academic Subjects: boards/universities, and the streams and subjects
// the application form offers for each previous qualification. Lists are kept A to Z.
const QualificationCatalogManagement = () => {
    const [catalog, setCatalog] = useState(null);
    const [level, setLevel] = useState('CLASS_12');
    const [newBoard, setNewBoard] = useState('');
    const [newStream, setNewStream] = useState('');
    const [newSubject, setNewSubject] = useState({});
    const [saving, setSaving] = useState(false);
    const [dirty, setDirty] = useState(false);

    useEffect(() => {
        api.get('/api/qualification-catalog')
            .then((res) => setCatalog(res.data.data))
            .catch(() => setCatalog({ boards: [], streams: [] }));
    }, []);

    const change = (next) => { setCatalog(next); setDirty(true); };
    const streams = (catalog?.streams || []).map((s, index) => ({ ...s, index })).filter((s) => s.level === level); // A to Z from the server; not re-sorted while a name is being typed
    const updateStream = (index, patch) => change({ ...catalog, streams: catalog.streams.map((s, i) => (i === index ? { ...s, ...patch } : s)) });

    const addBoard = () => {
        const name = newBoard.replace(/\s+/g, ' ').trim();
        if (!name) return;
        if (catalog.boards.some((b) => b.toLowerCase() === name.toLowerCase())) return setNewBoard('');
        change({ ...catalog, boards: [...catalog.boards, name].sort(byName) });
        setNewBoard('');
    };

    const addStream = () => {
        const name = newStream.replace(/\s+/g, ' ').trim();
        if (!name) return;
        if (streams.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
            Swal.fire({ icon: 'info', title: `"${name}" is already listed`, confirmButtonColor: '#0E1A3D' });
            return;
        }
        change({ ...catalog, streams: [...catalog.streams, { level, name, isActive: true, subjects: [] }] });
        setNewStream('');
    };

    const removeStream = async (stream) => {
        const ok = await Swal.fire({
            icon: 'warning', title: `Remove "${stream.name}"?`, text: 'Its subjects are removed too. Applications already saved keep their marks.',
            showCancelButton: true, confirmButtonText: 'Remove', confirmButtonColor: '#d33',
        });
        if (ok.isConfirmed) change({ ...catalog, streams: catalog.streams.filter((_, i) => i !== stream.index) });
    };

    const addSubject = (stream) => {
        const draft = newSubject[stream.index] || { name: '', type: 'COMPULSORY' };
        const name = draft.name.replace(/\s+/g, ' ').trim();
        if (!name) return;
        if (stream.subjects.some((s) => s.name.toLowerCase() === name.toLowerCase())) return;
        updateStream(stream.index, { subjects: [...stream.subjects, { name, type: draft.type }].sort((a, b) => byName(a.name, b.name)) });
        setNewSubject((prev) => ({ ...prev, [stream.index]: { name: '', type: draft.type } }));
    };

    const save = async () => {
        setSaving(true);
        try {
            const res = await api.put('/api/qualification-catalog', { boards: catalog.boards, streams: catalog.streams });
            setCatalog(res.data.data);
            setDirty(false);
            Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: 'Subjects saved', showConfirmButton: false, timer: 2500 });
        } catch (e) {
            Swal.fire({ icon: 'error', title: 'Could not save', text: e.response?.data?.message || 'Please try again.' });
        } finally {
            setSaving(false);
        }
    };

    if (!catalog) return <p className="p-6 text-sm text-gray-500">Loading…</p>;

    return (
        <div className="space-y-6" data-no-uppercase>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Academic Subjects</h2>
                    <p className="text-sm text-gray-600 dark:text-gray-300">
                        The boards, streams and subjects students pick from when they enter their previous marks on the application form.
                    </p>
                </div>
                <button type="button" onClick={save} disabled={!dirty || saving} className="min-h-11 rounded-full bg-[#0E1A3D] px-6 text-sm font-semibold text-white hover:bg-[#0A1430] disabled:opacity-50">
                    {saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
                </button>
            </div>

            {/* Boards and universities */}
            <section className={card}>
                <h3 className="font-semibold text-gray-900 dark:text-white">Boards and universities</h3>
                <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">Suggested on the form for the current course and for every previous qualification. Students can still type one that is not listed.</p>
                <div className="flex flex-wrap gap-2">
                    {catalog.boards.map((b) => (
                        <span key={b} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-800 dark:bg-white/10 dark:text-gray-100">
                            {b}
                            <button type="button" aria-label={`Remove ${b}`} onClick={() => change({ ...catalog, boards: catalog.boards.filter((x) => x !== b) })} className="ml-1 text-gray-500 hover:text-red-600">×</button>
                        </span>
                    ))}
                </div>
                <div className="mt-3 flex max-w-md gap-2">
                    <input value={newBoard} onChange={(e) => setNewBoard(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addBoard(); } }} className={input} placeholder="e.g. CHSE Odisha" />
                    <button type="button" onClick={addBoard} className="shrink-0 rounded-lg border border-gray-300 px-4 text-sm font-semibold text-gray-700 dark:border-gray-600 dark:text-gray-200">Add</button>
                </div>
            </section>

            {/* Streams and subjects per level */}
            <section className={card}>
                <h3 className="font-semibold text-gray-900 dark:text-white">Streams and subjects</h3>
                <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">Compulsory subjects are added for the student automatically when they pick the stream; optional subjects are picked by the student. Subjects are always shown A to Z.</p>
                <div className="mb-4 flex flex-wrap gap-2">
                    {QUALIFICATION_LEVELS.map((l) => (
                        <button key={l} type="button" onClick={() => setLevel(l)}
                            className={`rounded-full px-4 py-2 text-sm font-semibold ${level === l ? 'bg-[#0E1A3D] text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-200'}`}>
                            {QUALIFICATION_LABELS[l]}
                        </button>
                    ))}
                </div>

                {streams.length === 0 && <p className="py-3 text-sm text-gray-500">No streams for {QUALIFICATION_LABELS[level]} yet. Students type their subjects themselves until you add one.</p>}

                <div className="space-y-4">
                    {streams.map((stream) => {
                        const draft = newSubject[stream.index] || { name: '', type: 'COMPULSORY' };
                        return (
                            <div key={stream.index} className="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <input value={stream.name} onChange={(e) => updateStream(stream.index, { name: e.target.value })} aria-label="Stream name" className={`${input} max-w-xs font-semibold`} />
                                    <div className="flex items-center gap-4">
                                        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                                            <input type="checkbox" checked={stream.isActive !== false} onChange={(e) => updateStream(stream.index, { isActive: e.target.checked })} className="h-4 w-4" />
                                            Shown on the form
                                        </label>
                                        <button type="button" onClick={() => removeStream(stream)} className="text-sm font-semibold text-red-600 hover:underline">Remove stream</button>
                                    </div>
                                </div>
                                <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-700">
                                    {[...stream.subjects].sort((a, b) => byName(a.name, b.name)).map((sub) => (
                                        <li key={sub.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm text-gray-800 dark:text-gray-100">
                                            <span>{sub.name}</span>
                                            <span className="flex items-center gap-3">
                                                <select value={sub.type} aria-label={`${sub.name} type`}
                                                    onChange={(e) => updateStream(stream.index, { subjects: stream.subjects.map((x) => (x.name === sub.name ? { ...x, type: e.target.value } : x)) })}
                                                    className="rounded-md border border-gray-300 px-2 py-1 text-xs dark:border-gray-600 dark:bg-gray-700 dark:text-white">
                                                    <option value="COMPULSORY">Compulsory</option>
                                                    <option value="OPTIONAL">Optional</option>
                                                </select>
                                                <button type="button" onClick={() => updateStream(stream.index, { subjects: stream.subjects.filter((x) => x.name !== sub.name) })} className="text-xs font-semibold text-red-600 hover:underline">Remove</button>
                                            </span>
                                        </li>
                                    ))}
                                    {stream.subjects.length === 0 && <li className="py-2 text-sm text-gray-500">No subjects yet.</li>}
                                </ul>
                                <div className="mt-2 flex max-w-lg flex-wrap gap-2">
                                    <input value={draft.name} onChange={(e) => setNewSubject((prev) => ({ ...prev, [stream.index]: { ...draft, name: e.target.value } }))}
                                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSubject(stream); } }}
                                        className={`${input} flex-1`} placeholder="New subject, e.g. Physics" />
                                    <select value={draft.type} onChange={(e) => setNewSubject((prev) => ({ ...prev, [stream.index]: { ...draft, type: e.target.value } }))}
                                        className="rounded-lg border border-gray-300 px-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white" aria-label="New subject type">
                                        <option value="COMPULSORY">Compulsory</option>
                                        <option value="OPTIONAL">Optional</option>
                                    </select>
                                    <button type="button" onClick={() => addSubject(stream)} className="rounded-lg border border-gray-300 px-4 text-sm font-semibold text-gray-700 dark:border-gray-600 dark:text-gray-200">Add subject</button>
                                </div>
                            </div>
                        );
                    })}
                </div>

                <div className="mt-4 flex max-w-md gap-2">
                    <input value={newStream} onChange={(e) => setNewStream(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addStream(); } }}
                        className={input} placeholder={level === 'CLASS_12' ? 'New stream, e.g. Vocational' : 'New stream or degree, e.g. B.Sc.'} />
                    <button type="button" onClick={addStream} className="shrink-0 rounded-lg bg-[#0E1A3D] px-4 text-sm font-semibold text-white hover:bg-[#0A1430]">Add stream</button>
                </div>
            </section>
        </div>
    );
};

export default QualificationCatalogManagement;
