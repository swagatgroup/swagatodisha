const mongoose = require('mongoose');

const studentApplicationSchema = new mongoose.Schema({
    // Reference to User
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },

    // Application ID
    applicationId: {
        type: String,
        required: true
    },

    // Is this the student's own application?
    isOwnApplication: {
        type: Boolean,
        default: false
    },

    // Application Status
    status: {
        type: String,
        enum: [
            'DRAFT',
            'SUBMITTED',
            'UNDER_REVIEW',
            'APPROVED',
            'COMPLETION_REQUESTED',
            'REJECTED',
            'CANCELLED',
            'COMPLETE'
        ],
        default: 'DRAFT'
    },

    // Current Stage in Workflow
    currentStage: {
        type: String,
        enum: [
            'REGISTRATION',
            'DOCUMENTS',
            'APPLICATION_PDF',
            'TERMS_CONDITIONS',
            'SUBMITTED',
            'UNDER_REVIEW',
            'APPROVED',
            'REJECTED',
            'COMPLETE'
        ],
        default: 'REGISTRATION'
    },

    // Personal Information
    personalDetails: {
        fullName: {
            type: String,
            required: true,
            trim: true
        },
        fathersName: {
            type: String,
            required: function() { return this.status !== 'DRAFT'; },
            trim: true
        },
        mothersName: {
            type: String,
            required: function() { return this.status !== 'DRAFT'; },
            trim: true
        },
        dateOfBirth: {
            type: Date,
            required: function() { return this.status !== 'DRAFT'; }
        },
        gender: {
            type: String,
            enum: ['Male', 'Female', 'Other', 'Prefer not to say'],
            required: function() { return this.status !== 'DRAFT'; }
        },
        aadharNumber: {
            type: String,
            required: function() { return this.status !== 'DRAFT'; },
            validate: {
                validator: function (v) { return /^\d{12}$/.test(v); },
                message: 'Aadhar number must be 12 digits'
            }
        },
        category: {
            type: String,
            trim: true
        },
        // PM Kisan / CM Kisan registration numbers (General/OBC free admission needs either one)
        pmKisanNumber: {
            type: String,
            trim: true,
            uppercase: true,
            match: [/^[A-Z0-9]{0,20}$/, 'PM Kisan number can have up to 20 capital letters and digits']
        },
        cmKisanNumber: {
            type: String,
            trim: true,
            uppercase: true,
            match: [/^[A-Z0-9]{0,20}$/, 'CM Kisan number can have up to 20 capital letters and digits']
        },
        // OTR (One Time Registration) number: mandatory for free admission on new registrations, older applications may not have it
        otrNumber: {
            type: String,
            trim: true,
            uppercase: true,
            match: [/^[A-Z0-9]{0,20}$/, 'OTR number can have up to 20 capital letters and digits']
        },
        // APAAR ID: optional for everyone
        apaarId: {
            type: String,
            trim: true,
            match: [/^(\d{12})?$/, 'APAAR ID must be 12 digits']
        },
        religion: {
            type: String,
            trim: true
        },
        nationality: {
            type: String,
            default: 'Indian',
            trim: true
        },
        maritalStatus: {
            type: String,
            enum: ['Unmarried', 'Married', null, '']
        },
        // Disability: certificate (UDID card / disability certificate) is uploaded as disability_certificate
        hasDisability: { type: Boolean, default: false },
        disabilityType: { type: String, trim: true },
        disabilityPercentage: { type: Number, min: 0, max: 100 },
        // Ex-serviceman, or ward/dependent of one: certificate uploaded as ex_serviceman_certificate
        isExServiceman: { type: Boolean, default: false },
        exServicemanRelation: { type: String, enum: ['Self', 'Ward / Dependent', null, ''] }
    },

    // Contact Details
    contactDetails: {
        primaryPhone: {
            type: String,
            required: true,
            validate: {
                validator: function (v) { return /^[6-9]\d{9}$/.test(v); },
                message: 'Phone number must be a valid 10-digit Indian mobile number'
            }
        },

        secondaryPhone: {
            type: String,
            validate: {
                validator: function (v) {
                    if (!v) return true;
                    return /^[6-9]\d{9}$/.test(v);
                },
                message: 'Secondary phone must be a valid 10-digit Indian mobile number'
            }
        },
        email: {
            type: String,
            required: true,
            lowercase: true,
            trim: true
        },
        permanentAddress: {
            street: { type: String, required: function() { return this.status !== 'DRAFT'; } },
            city: { type: String, required: function() { return this.status !== 'DRAFT'; } },
            district: { type: String, required: function() { return this.status !== 'DRAFT'; }, trim: true },
            state: { type: String, required: function() { return this.status !== 'DRAFT'; } },
            pincode: {
                type: String,
                required: function() { return this.status !== 'DRAFT'; },
                validate: {
                    validator: function (v) { return /^\d{6}$/.test(v); },
                    message: 'Pincode must be 6 digits'
                }
            },
            country: { type: String, default: 'India' }
        },
        // Present address; same as permanent when this is true
        presentSameAsPermanent: { type: Boolean, default: false },
        currentAddress: {
            street: String,
            city: String,
            state: String,
            district: { type: String, trim: true },
            pincode: {
                type: String,
                validate: {
                    validator: function (v) {
                        if (!v) return true;
                        return /^\d{6}$/.test(v);
                    },
                    message: 'Pincode must be 6 digits'
                }
            },
            country: { type: String, default: 'India' }
        }
    },

    // Course Details
    courseDetails: {
        selectedCourse: {
            type: String,
            required: function() { return this.status !== 'DRAFT'; }
        },
        customCourse: String,
        institutionName: String,
        selectedCollege: {
            type: mongoose.Schema.Types.Mixed, // Can be ObjectId or String
            ref: 'Campus'
        },
        stream: String,
        campus: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Campus'
        },
        admissionType: {
            type: String,
            enum: ['free', 'paid'],
            default: 'paid'
        },
        // Copied from the course when it is chosen (pre-save below), so later course edits don't change it.
        // Older applications don't have these.
        category: { type: String, enum: ['BOARD', 'UNIVERSITY'] },
        session: String,      // BOARD only, one of the course's sessions
        semesters: Number,    // UNIVERSITY only
        durationYears: Number,
        // Board / university of the course being applied for (e.g. CHSE Odisha)
        board: { type: String, trim: true }
    },

    // Previous qualifications with subject-wise marks (page 3 of the application PDF)
    academicQualifications: {
        type: [{
            level: { type: String, enum: require('../config/qualifications').QUALIFICATION_LEVELS, required: true },
            className: { type: String, trim: true }, // e.g. Class 8 (before 10th) or Ph.D. (after Master's)
            stream: { type: String, trim: true },
            board: { type: String, trim: true },
            institution: { type: String, trim: true },
            rollNumber: { type: String, trim: true },
            yearOfPassing: { type: Number, min: 1950, max: 2100 },
            subjects: [{
                _id: false,
                name: { type: String, trim: true, required: true },
                type: { type: String, enum: ['COMPULSORY', 'OPTIONAL'], default: 'COMPULSORY' },
                fullMarks: { type: Number, min: 0 },
                marksObtained: { type: Number, min: 0 }
            }],
            totalFullMarks: { type: Number, min: 0 },
            totalMarksObtained: { type: Number, min: 0 },
            percentage: { type: Number, min: 0, max: 100 },
            grade: { type: String, trim: true } // division / grade / CGPA as printed on the marksheet
        }],
        default: undefined
    },

    // Undertaking (page 2 of the PDF): the student's photo and signature, and the agent's when an
    // agent filled the form. Photos are taken with the person's consent on the form.
    undertaking: {
        studentPhotoUrl: String,
        studentPhotoAt: Date,
        studentSignatureUrl: String,
        studentAcceptedAt: Date,
        agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        agentName: { type: String, trim: true },
        agentPhotoUrl: String,
        agentPhotoAt: Date,
        agentSignatureUrl: String,
        agentAcceptedAt: Date
    },

    // Guardian Details
    guardianDetails: {
        guardianName: {
            type: String,
            required: function() { return this.status !== 'DRAFT'; },
            trim: true
        },
        relationship: {
            type: String,
            enum: ['Father', 'Mother', 'Brother', 'Sister', 'Uncle', 'Aunt', 'Grandfather', 'Grandmother', 'Other'],
            required: function() { return this.status !== 'DRAFT'; }
        },
        guardianPhone: {
            type: String,
            required: function() { return this.status !== 'DRAFT'; },
            validate: {
                validator: function (v) { return /^[6-9]\d{9}$/.test(v); },
                message: 'Guardian phone must be a valid 10-digit Indian mobile number'
            }
        },
        guardianEmail: {
            type: String,
            lowercase: true,
            trim: true
        },
        alternativeContact: {
            name: String,
            phone: {
                type: String,
                validate: {
                    validator: function (v) {
                        if (!v) return true;
                        return /^[6-9]\d{9}$/.test(v);
                    },
                    message: 'Alternative contact phone must be a valid 10-digit Indian mobile number'
                }
            },
            relationship: String
        },
        guardianAddress: {
            street: String,
            city: String,
            state: String,
            pincode: {
                type: String,
                validate: {
                    validator: function (v) {
                        if (!v) return true;
                        return /^\d{6}$/.test(v);
                    },
                    message: 'Guardian address pincode must be 6 digits'
                }
            },
            country: { type: String, default: 'India' }
        }
    },

    // Financial Details
    financialDetails: {
        bankAccountNumber: String,
        ifscCode: String,
        accountHolderName: String,
        bankName: String
    },

    // Documents
    documents: [{
        documentType: {
            type: String,
            required: true
        },
        fileName: {
            type: String,
            required: true
        },
        filePath: {
            type: String,
            required: true
        },
        storageType: {
            type: String,
            enum: ['cloudinary', 'local'],
            default: 'cloudinary'
        },
        cloudinaryPublicId: {
            type: String
        },
        fileSize: Number,
        mimeType: String,
        uploadedAt: {
            type: Date,
            default: Date.now
        },
        status: {
            type: String,
            enum: ['PENDING', 'APPROVED', 'REJECTED'],
            default: 'PENDING'
        },
        remarks: String,
        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        },
        reviewedAt: Date
    }],

    // Application PDF
    applicationPdf: {
        filePath: String,
        generatedAt: Date,
        version: String
    },

    // Terms and Conditions
    termsAccepted: {
        type: Boolean,
        default: false
    },
    termsAcceptedAt: Date,

    // Workflow History
    workflowHistory: [{
        stage: String,
        status: String,
        timestamp: {
            type: Date,
            default: Date.now
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        },
        remarks: String,
        action: {
            type: String,
            enum: ['SAVE_DRAFT', 'SUBMIT', 'APPROVE', 'REJECT', 'REQUEST_MODIFICATION', 'RESUBMIT']
        }
    }],

    // Assignment Information
    assignedAgent: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    assignedStaff: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Admin',
        default: null
    },

    // Referral Information
    referralInfo: {
        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null
        },
        referralCode: String,
        referralType: {
            type: String,
            enum: ['student', 'agent', 'staff', 'super_admin', null],
            default: null
        }
    },

    // Submitter Information - who actually submitted this application
    submittedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    submitterRole: {
        type: String,
        enum: ['student', 'agent', 'staff', 'super_admin'],
        required: true
    },

    // Review Information
    reviewInfo: {
        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        },
        reviewedAt: Date,
        remarks: String,
        rejectionReason: String,
        rejectionMessage: String,
        rejectionDetails: [{
            section: String, // 'documents', 'personalDetails', 'academicDetails', etc.
            issue: String,
            message: String,
            requiresResubmission: { type: Boolean, default: true }
        }]
    },

    // Progress Tracking
    progress: {
        registrationComplete: { type: Boolean, default: false },
        documentsComplete: { type: Boolean, default: false },
        applicationPdfGenerated: { type: Boolean, default: false },
        termsAccepted: { type: Boolean, default: false },
        submitted: { type: Boolean, default: false }
    },

    // Timestamps
    submittedAt: Date,
    lastModified: {
        type: Date,
        default: Date.now
    },

    // Review Status for Staff Verification
    reviewStatus: {
        documentsVerified: {
            type: Boolean,
            default: false
        },
        // Overall document review status for the application
        overallDocumentReviewStatus: {
            type: String,
            enum: ['NOT_VERIFIED', 'PARTIALLY_APPROVED', 'ALL_APPROVED', 'ALL_REJECTED'],
            default: 'NOT_VERIFIED'
        },
        // Aggregated counts of document decisions
        documentCounts: {
            total: { type: Number, default: 0 },
            approved: { type: Number, default: 0 },
            rejected: { type: Number, default: 0 },
            pending: { type: Number, default: 0 }
        },
        personalDetailsVerified: {
            type: Boolean,
            default: false
        },
        academicDetailsVerified: {
            type: Boolean,
            default: false
        },
        guardianDetailsVerified: {
            type: Boolean,
            default: false
        },
        financialDetailsVerified: {
            type: Boolean,
            default: false
        },
        overallApproved: {
            type: Boolean,
            default: false
        },
        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        },
        reviewedAt: Date,
        feedbackSummary: String,
        comments: [{
            type: {
                type: String
            },
            comment: String,
            reviewedBy: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User'
            },
            reviewedAt: {
                type: Date,
                default: Date.now
            }
        }]
    },

    // Generated Files
    combinedPdfUrl: String,
    documentsZipUrl: String,

    // Resubmission Tracking
    resubmissionInfo: {
        isResubmission: { type: Boolean, default: false },
        originalApplicationId: String,
        resubmissionCount: { type: Number, default: 0 },
        resubmissionReason: String,
        resubmittedAt: Date,
        resubmittedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        }
    },

    // Academic progress after admission (separate from the admission workflow `status`).
    // Set once the application is COMPLETE; moved forward each session by utils/sessionRollover.js.
    academic: {
        admissionSession: Number, // batch start year, e.g. 2024; never changes
        currentSession: Number,   // session the student is in now, e.g. 2025
        yearOfStudy: Number,      // 1, 2, 3...
        status: { type: String, enum: ['ACTIVE', 'COMPLETED', 'DISCONTINUED'] },
        statusChangedAt: Date,
        statusChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
        discontinuedReason: String,
        history: {
            type: [{
                session: Number,
                yearOfStudy: Number,
                status: String,
                at: Date,
                by: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' }
            }],
            default: undefined
        }
    },

    // Payment & Financial Tracking
    financialStatus: {
        totalFees: { type: Number, default: 0 },
        paidAmount: { type: Number, default: 0 },
        dueAmount: { type: Number, default: 0 },
        lastPaymentDate: { type: Date },
        receiptUrl: { type: String },
        paymentStatus: {
            type: String,
            enum: ['PENDING', 'PARTIAL', 'COMPLETED', 'OVERDUE'],
            default: 'PENDING'
        },
        installments: [{
            installmentNumber: Number,
            amount: Number,
            date: { type: Date, default: Date.now },
            receiptUrl: String,
            status: { type: String, enum: ['PENDING', 'VERIFIED', 'REJECTED'], default: 'PENDING' },
            verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
            verifiedAt: Date,
            remarks: String,
            paymentMethod: { type: String, default: 'Bank Transfer' }
        }]
    }
}, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// Pre-save middleware to generate application ID
studentApplicationSchema.pre('save', async function (next) {
    if (this.isNew && !this.applicationId) {
        let applicationId;
        let isUnique = false;

        while (!isUnique) {
            const year = new Date().getFullYear().toString().substr(-2);
            const random = Math.random().toString().substr(2, 6).toUpperCase();
            applicationId = `APP${year}${random}`;

            const existingApp = await this.constructor.findOne({ applicationId });
            if (!existingApp) {
                isUnique = true;
            }
        }

        this.applicationId = applicationId;
    }
    next();
});

// Instance Methods
studentApplicationSchema.methods.updateStage = function (stage, updatedBy, remarks = '', action = 'SAVE_DRAFT') {
    this.currentStage = stage;
    this.workflowHistory.push({
        stage,
        status: this.status,
        updatedBy,
        remarks,
        action,
        timestamp: new Date()
    });
    this.lastModified = new Date();
    return this.save();
};

studentApplicationSchema.methods.saveDraft = function (updatedBy) {
    this.status = 'DRAFT';
    this.workflowHistory.push({
        stage: this.currentStage,
        status: 'DRAFT',
        updatedBy,
        action: 'SAVE_DRAFT',
        timestamp: new Date()
    });
    this.lastModified = new Date();
    return this.save();
};

studentApplicationSchema.methods.submitApplication = function (updatedBy) {
    // Set status to SUBMITTED when application is submitted
    this.status = 'SUBMITTED';
    this.currentStage = 'SUBMITTED';
    this.submittedAt = new Date();
    this.progress.submitted = true;

    this.workflowHistory.push({
        stage: 'SUBMITTED',
        status: 'SUBMITTED',
        updatedBy,
        action: 'SUBMIT',
        remarks: 'Application submitted successfully',
        timestamp: new Date()
    });
    this.lastModified = new Date();
    return this.save();
};

studentApplicationSchema.methods.approveApplication = function (reviewedBy, remarks = '') {
    this.status = 'APPROVED';
    this.currentStage = 'APPROVED';
    this.reviewInfo = {
        reviewedBy,
        reviewedAt: new Date(),
        remarks
    };

    this.workflowHistory.push({
        stage: 'APPROVED',
        status: 'APPROVED',
        updatedBy: reviewedBy,
        action: 'APPROVE',
        remarks,
        timestamp: new Date()
    });
    this.lastModified = new Date();
    return this.save();
};

studentApplicationSchema.methods.rejectApplication = function (reviewedBy, rejectionReason, remarks = '', rejectionMessage = '', rejectionDetails = []) {
    this.status = 'REJECTED';
    this.currentStage = 'REJECTED';
    this.reviewInfo = {
        reviewedBy,
        reviewedAt: new Date(),
        remarks,
        rejectionReason,
        rejectionMessage,
        rejectionDetails
    };

    this.workflowHistory.push({
        stage: 'REJECTED',
        status: 'REJECTED',
        updatedBy: reviewedBy,
        action: 'REJECT',
        remarks,
        rejectionReason,
        rejectionMessage,
        timestamp: new Date()
    });
    this.lastModified = new Date();
    return this.save();
};

studentApplicationSchema.methods.assignToAgent = function (agentId) {
    this.assignedAgent = agentId;
    return this.save();
};

studentApplicationSchema.methods.assignToStaff = function (staffId) {
    this.assignedStaff = staffId;
    return this.save();
};

studentApplicationSchema.methods.resubmitApplication = function (resubmittedBy, resubmissionReason = '') {
    this.status = 'SUBMITTED';
    this.currentStage = 'SUBMITTED';
    this.submittedAt = new Date();
    this.progress.submitted = true;
    
    // Update resubmission info
    this.resubmissionInfo = {
        isResubmission: true,
        originalApplicationId: this.applicationId,
        resubmissionCount: (this.resubmissionInfo?.resubmissionCount || 0) + 1,
        resubmissionReason,
        resubmittedAt: new Date(),
        resubmittedBy
    };

    // Clear previous review info for fresh review
    this.reviewInfo = {};
    this.reviewStatus = {
        documentsVerified: false,
        overallDocumentReviewStatus: 'NOT_VERIFIED',
        documentCounts: {
            total: this.documents?.length || 0,
            approved: 0,
            rejected: 0,
            pending: this.documents?.length || 0
        },
        personalDetailsVerified: false,
        academicDetailsVerified: false,
        guardianDetailsVerified: false,
        financialDetailsVerified: false,
        overallApproved: false
    };

    this.workflowHistory.push({
        stage: 'SUBMITTED',
        status: 'SUBMITTED',
        updatedBy: resubmittedBy,
        action: 'RESUBMIT',
        remarks: `Application resubmitted. Reason: ${resubmissionReason}`,
        timestamp: new Date()
    });
    this.lastModified = new Date();
    return this.save();
};

// Static Methods
studentApplicationSchema.statics.getByStatus = function (status) {
    return this.find({ status }).populate('user', 'fullName email phoneNumber');
};

studentApplicationSchema.statics.getByStage = function (stage) {
    return this.find({ currentStage: stage }).populate('user', 'fullName email phoneNumber');
};

studentApplicationSchema.statics.getByAgent = function (agentId) {
    return this.find({ assignedAgent: agentId }).populate('user', 'fullName email phoneNumber');
};

studentApplicationSchema.statics.getByStaff = function (staffId) {
    return this.find({ assignedStaff: staffId }).populate('user', 'fullName email phoneNumber');
};

studentApplicationSchema.statics.getBySubmitter = function (submitterId) {
    return this.find({ submittedBy: submitterId })
        .populate('user', 'fullName email phoneNumber')
        .populate('submittedBy', 'fullName email')
        .sort({ createdAt: -1 });
};

// Indexes
studentApplicationSchema.index({ user: 1 });
studentApplicationSchema.index({ applicationId: 1 }, { unique: true });
studentApplicationSchema.index({ status: 1 });
studentApplicationSchema.index({ currentStage: 1 });
studentApplicationSchema.index({ assignedAgent: 1 });
studentApplicationSchema.index({ assignedStaff: 1 });
studentApplicationSchema.index({ submittedBy: 1 });
studentApplicationSchema.index({ submitterRole: 1 });
studentApplicationSchema.index({ createdAt: -1 });
studentApplicationSchema.index({ lastModified: -1 });

// Partial index for Aadhar uniqueness only for student-submitted applications
studentApplicationSchema.index(
    { 'personalDetails.aadharNumber': 1 },
    {
        unique: true,
        // MongoDB rejects sparse together with partialFilterExpression (the index was never built);
        // $gt: '' does the sparse part: drafts with no/empty Aadhaar are left out of the index
        partialFilterExpression: { submitterRole: 'student', 'personalDetails.aadharNumber': { $gt: '' } }
    }
);

// Remember the loaded status/course so the seat check only runs when an application starts taking a seat
const seatCourseKey = (doc) => `${doc.courseDetails?.selectedCollege || ''}|${doc.courseDetails?.selectedCourse || ''}`;
const COURSE_SNAPSHOT_FIELDS = ['category', 'session', 'semesters', 'durationYears'];
studentApplicationSchema.post('init', function () {
    this.$locals.loadedStatus = this.status;
    this.$locals.loadedCourse = seatCourseKey(this);
    this.$locals.loadedCourseSnapshot = Object.fromEntries(COURSE_SNAPSHOT_FIELDS.map(f => [f, this.courseDetails?.[f]]));
});

studentApplicationSchema.pre('save', async function () {
    const { SEAT_FREE_STATUSES, batchYear, checkSeatAvailability, findCollegeCourse } = require('../utils/courseSeats');

    // Course snapshot: taken when a course is chosen (new application, course changed, or a draft without one).
    // Otherwise the stored values are kept even if an edit form sends courseDetails without them;
    // only the BOARD session may be changed, to another session of the same course.
    const loadedSnapshot = this.$locals.loadedCourseSnapshot || {};
    const requestedSession = this.courseDetails?.session;
    const takeSnapshot = this.isNew
        || this.$locals.loadedCourse !== seatCourseKey(this)
        || (!loadedSnapshot.category && this.$locals.loadedStatus === 'DRAFT');
    if (this.courseDetails && takeSnapshot) {
        const course = await findCollegeCourse(this);
        const sessions = course?.category === 'BOARD' ? (course.sessions || []) : [];
        this.set('courseDetails.category', course?.category || undefined);
        this.set('courseDetails.semesters', course?.category === 'UNIVERSITY' ? course.semesters : undefined);
        this.set('courseDetails.durationYears', course?.durationYears || undefined);
        this.set('courseDetails.session', sessions.find(s => s === String(requestedSession || '').toUpperCase())
            || (sessions.length === 1 ? sessions[0] : undefined));
    } else if (this.courseDetails) {
        COURSE_SNAPSHOT_FIELDS.forEach(f => this.set(`courseDetails.${f}`, loadedSnapshot[f]));
        if (loadedSnapshot.category === 'BOARD' && requestedSession && requestedSession !== loadedSnapshot.session) {
            const course = await findCollegeCourse(this);
            const session = (course?.sessions || []).find(s => s === String(requestedSession).toUpperCase());
            if (session) this.set('courseDetails.session', session);
        }
    }

    // Newly admitted: start the academic record (batch = registration year, 1st year)
    if (this.status === 'COMPLETE' && !this.academic?.status) {
        const batch = batchYear(this);
        this.set('academic', { admissionSession: batch, currentSession: batch, yearOfStudy: 1, status: 'ACTIVE', statusChangedAt: new Date() });
    }

    // LIMITED seats: block when the application starts holding a seat (submitted, resubmitted, or moved to another course)
    if (SEAT_FREE_STATUSES.includes(this.status) || this.academic?.status === 'DISCONTINUED') return;
    const alreadyHoldsSeat = !this.isNew
        && !SEAT_FREE_STATUSES.includes(this.$locals.loadedStatus)
        && this.$locals.loadedCourse === seatCourseKey(this);
    if (alreadyHoldsSeat) return;
    const seatError = await checkSeatAvailability(this);
    if (seatError) {
        const error = new Error(seatError);
        error.code = 'SEATS_FULL';
        throw error;
    }
});

studentApplicationSchema.plugin(require('../utils/uppercaseText'));

module.exports = mongoose.model('StudentApplication', studentApplicationSchema, 'studentapplications');
