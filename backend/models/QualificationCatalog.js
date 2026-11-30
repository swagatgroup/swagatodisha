const mongoose = require('mongoose');
const { QUALIFICATION_LEVELS } = require('../config/qualifications');

// One document: boards/universities and the streams with their subjects that the
// application form offers for previous qualifications. Managed in Website Management.
const subjectSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 80 },
    type: { type: String, enum: ['COMPULSORY', 'OPTIONAL'], default: 'COMPULSORY' }
}, { _id: false });

const streamSchema = new mongoose.Schema({
    level: { type: String, enum: QUALIFICATION_LEVELS, required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    subjects: { type: [subjectSchema], default: [] },
    isActive: { type: Boolean, default: true }
});

const qualificationCatalogSchema = new mongoose.Schema({
    boards: { type: [{ type: String, trim: true, maxlength: 100 }], default: [] },
    streams: { type: [streamSchema], default: [] },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' }
}, { timestamps: true });

module.exports = mongoose.model('QualificationCatalog', qualificationCatalogSchema);
