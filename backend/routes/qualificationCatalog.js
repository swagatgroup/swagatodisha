const express = require('express');
const QualificationCatalog = require('../models/QualificationCatalog');
const { protect, requirePower } = require('../middleware/auth');
const { QUALIFICATION_LEVELS, DEFAULT_CATALOG } = require('../config/qualifications');

const router = express.Router();

const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });

// Subjects and boards are always returned A to Z so every list on the form is in order
const sorted = (doc) => ({
    boards: [...(doc.boards || [])].sort(byName),
    streams: (doc.streams || []).map((s) => ({
        _id: s._id,
        level: s.level,
        name: s.name,
        isActive: s.isActive !== false,
        subjects: [...(s.subjects || [])].map((x) => ({ name: x.name, type: x.type })).sort((a, b) => byName(a.name, b.name))
    })).sort((a, b) => QUALIFICATION_LEVELS.indexOf(a.level) - QUALIFICATION_LEVELS.indexOf(b.level) || byName(a.name, b.name)),
    updatedAt: doc.updatedAt
});

// First use: start from the default catalogue so the form is never empty
const loadCatalog = async () => {
    let doc = await QualificationCatalog.findOne();
    if (!doc) {
        doc = await QualificationCatalog.create({
            boards: DEFAULT_CATALOG.boards,
            streams: DEFAULT_CATALOG.streams.map((s) => ({
                level: s.level,
                name: s.name,
                subjects: s.subjects.map(([name, type]) => ({ name, type }))
            }))
        });
    }
    return doc;
};

// @route GET /api/qualification-catalog  (public: the registration form reads it)
router.get('/', async (req, res) => {
    try {
        const doc = await loadCatalog();
        res.json({ success: true, data: sorted(doc) });
    } catch (err) {
        console.error('Qualification catalog error:', err);
        res.status(500).json({ success: false, message: 'Could not load subjects' });
    }
});

const clean = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);

// @route PUT /api/qualification-catalog  { boards: [String], streams: [{ level, name, isActive, subjects: [{ name, type }] }] }
router.put('/', protect, requirePower('website_management'), async (req, res) => {
    try {
        const { boards, streams } = req.body || {};
        if (!Array.isArray(boards) || !Array.isArray(streams)) {
            return res.status(400).json({ success: false, message: 'Send the full list of boards and streams' });
        }
        const boardSet = new Map();
        boards.map((b) => clean(b, 100)).filter(Boolean).forEach((b) => boardSet.set(b.toLowerCase(), b));

        const seenStreams = new Set();
        const cleanStreams = [];
        for (const s of streams) {
            const level = QUALIFICATION_LEVELS.includes(s?.level) ? s.level : null;
            const name = clean(s?.name, 80);
            if (!level || !name) return res.status(400).json({ success: false, message: 'Every stream needs a level and a name' });
            const key = `${level}|${name.toLowerCase()}`;
            if (seenStreams.has(key)) return res.status(400).json({ success: false, message: `"${name}" is listed twice under the same level` });
            seenStreams.add(key);
            const subjects = new Map();
            (Array.isArray(s.subjects) ? s.subjects : []).forEach((x) => {
                const subject = clean(x?.name, 80);
                if (subject) subjects.set(subject.toLowerCase(), { name: subject, type: x?.type === 'OPTIONAL' ? 'OPTIONAL' : 'COMPULSORY' });
            });
            cleanStreams.push({ level, name, isActive: s.isActive !== false, subjects: [...subjects.values()] });
        }

        const doc = await loadCatalog();
        doc.boards = [...boardSet.values()];
        doc.streams = cleanStreams;
        doc.updatedBy = req.user._id;
        await doc.save();
        res.json({ success: true, message: 'Subjects saved', data: sorted(doc) });
    } catch (err) {
        console.error('Qualification catalog save error:', err);
        res.status(500).json({ success: false, message: 'Could not save subjects' });
    }
});

module.exports = router;
