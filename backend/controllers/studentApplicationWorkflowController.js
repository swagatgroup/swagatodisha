const mongoose = require('mongoose');
const { canEditApplication, editLockedMessage } = require('../utils/applicationEditLock');
const { hasPower } = require('../config/seniorPowers');
const StudentApplication = require('../models/StudentApplication');
const User = require('../models/User');
const PDFGenerator = require('../utils/pdfGenerator');
const path = require('path');
const documentRequirements = require('../config/documentRequirements');
const CollegeCourse = require('../models/CollegeCourse');
const College = require('../models/College');
const { findCollegeCourse } = require('../utils/courseSeats');
const {
    QUALIFICATION_LEVELS, QUALIFICATION_LABELS, QUALIFICATION_DOCUMENTS, requiredQualifications, resolveAdmissionLevel
} = require('../config/qualifications');

// Upload slots that belong to a qualification level (required by the course level, not always)
const ACADEMIC_DOC_KEYS = new Set(Object.values(QUALIFICATION_DOCUMENTS).flat());

// Admission level of the application: its stream (10th / 12th), the course level, or the course name
const getAdmissionLevel = async (application) => {
    try {
        return resolveAdmissionLevel(await findCollegeCourse(application), application.courseDetails?.stream);
    } catch (e) {
        return undefined;
    }
};

// Undertaking (page 2 of the PDF): anyone saving the form may set the student's photo/signature;
// only an agent may set the agent part, and the agent is always the logged-in agent.
const UNDERTAKING_STUDENT_KEYS = ['studentPhotoUrl', 'studentPhotoAt', 'studentSignatureUrl', 'studentAcceptedAt'];
const UNDERTAKING_AGENT_KEYS = ['agentPhotoUrl', 'agentPhotoAt', 'agentSignatureUrl', 'agentAcceptedAt'];
const cleanUndertakingValue = (key, value) => {
    if (value === null || value === '') return undefined;
    if (key.endsWith('Url')) return typeof value === 'string' && /^(https?:\/\/|\/)/.test(value) ? value : undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
};
const mergeUndertaking = (existing, incoming, user) => {
    const prev = existing && typeof existing.toObject === 'function' ? existing.toObject() : (existing || {});
    const next = { ...prev };
    if (!incoming || typeof incoming !== 'object') return next;
    const apply = (keys) => keys.forEach((k) => {
        if (incoming[k] !== undefined) next[k] = cleanUndertakingValue(k, incoming[k]);
    });
    apply(UNDERTAKING_STUDENT_KEYS);
    if (user?.role === 'agent') {
        apply(UNDERTAKING_AGENT_KEYS);
        if (UNDERTAKING_AGENT_KEYS.some((k) => next[k])) {
            next.agent = user._id;
            next.agentName = user.fullName || next.agentName;
        }
    }
    return next;
};

// Previous qualifications from the form: known levels only, numbers as numbers, blanks dropped
const toNumber = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? undefined : Number(v));
const cleanAcademicQualifications = (list) => {
    if (!Array.isArray(list)) return undefined;
    return list
        .filter((q) => q && QUALIFICATION_LEVELS.includes(q.level))
        .map((q) => ({
            level: q.level,
            className: q.className || undefined,
            stream: q.stream || undefined,
            board: q.board || undefined,
            institution: q.institution || undefined,
            rollNumber: q.rollNumber || undefined,
            yearOfPassing: toNumber(q.yearOfPassing),
            subjects: (Array.isArray(q.subjects) ? q.subjects : [])
                .filter((x) => x && String(x.name || '').trim())
                .map((x) => ({
                    name: String(x.name).trim(),
                    type: x.type === 'OPTIONAL' ? 'OPTIONAL' : 'COMPULSORY',
                    fullMarks: toNumber(x.fullMarks),
                    marksObtained: toNumber(x.marksObtained)
                })),
            totalFullMarks: toNumber(q.totalFullMarks),
            totalMarksObtained: toNumber(q.totalMarksObtained),
            percentage: toNumber(q.percentage),
            grade: q.grade || undefined
        }));
};

// Enrich courseDetails with human-readable institutionName from College model
// The schema only accepts 'free' | 'paid'. The registration forms leave admissionType empty when
// the default "Paid" option is never clicked, and an empty value fails enum validation, which
// made the whole save (including uploaded documents) fail for paid students.
const normalizeAdmissionType = (courseDetails, fallback) => {
    if (!courseDetails || typeof courseDetails !== 'object') return courseDetails;
    const valid = ['free', 'paid'];
    const admissionType = valid.includes(courseDetails.admissionType)
        ? courseDetails.admissionType
        : (valid.includes(fallback) ? fallback : 'paid');
    return { ...courseDetails, admissionType };
};

// Inactive institutes are hidden from the application form; also refuse them server-side so a form
// opened before the institute was deactivated can't still pick it. Keeping an already-stored
// institute is allowed, so existing applications remain editable.
const isInactiveCollegeSelection = async (newCollegeId, currentCollegeId) => {
    if (!newCollegeId || !mongoose.Types.ObjectId.isValid(newCollegeId)) return false;
    if (currentCollegeId && currentCollegeId.toString() === newCollegeId.toString()) return false;
    const college = await College.findById(newCollegeId).select('isActive').lean();
    return !!college && college.isActive === false;
};
const INACTIVE_COLLEGE_MESSAGE = 'The selected institute is not accepting applications. Please choose another institute.';
// Same rule for courses (stored on the application by name within the selected institute)
const isInactiveCourseSelection = async (collegeId, courseName, currentCourseName) => {
    if (!courseName || !collegeId || !mongoose.Types.ObjectId.isValid(collegeId)) return false;
    if (currentCourseName && currentCourseName === courseName) return false;
    return !!(await CollegeCourse.exists({ college: collegeId, courseName, isActive: false }));
};
const INACTIVE_COURSE_MESSAGE = 'The selected course is not accepting applications. Please choose another course.';

const enrichCourseDetails = async (courseDetails) => {
    if (!courseDetails) return courseDetails;
    const enriched = normalizeAdmissionType(courseDetails);
    if (courseDetails.selectedCollege && !enriched.institutionName) {
        try {
            const college = await College.findById(courseDetails.selectedCollege).select('name');
            if (college) {
                enriched.institutionName = college.name;
            }
        } catch (e) {
            console.error('enrichCourseDetails: could not fetch college name', e.message);
        }
    }
    return enriched;
};

const calculateTotalFees = async (courseDetails, category) => {
    let totalFees = 0;
    if (courseDetails?.admissionType === 'paid' && courseDetails?.selectedCollege && courseDetails?.selectedCourse) {
        try {
            const course = await CollegeCourse.findOne({
                college: courseDetails.selectedCollege,
                courseName: courseDetails.selectedCourse
            });
            if (course) {
                totalFees = course.price || 0;
            }
        } catch (error) {
            console.error('Error fetching course price:', error);
        }
    }
    return totalFees;
};

// Document validation helper functions
// options.admissionLevel: level of the course (decides which qualification documents are required)
const validateDocumentRequirements = (documents, application, options = {}) => {
    const errors = [];
    const missing = []; // [{ key, label }] for UIs that let staff upload what's missing
    const warnings = [];
    let missingKisanNumber = false;

    // Base required documents; qualification documents are added below by course level
    const requiredDocs = documentRequirements.required.filter(d => !ACADEMIC_DOC_KEYS.has(d.key));
    const getConfigDoc = (key) => [...documentRequirements.required, ...documentRequirements.optional].find(d => d.key === key);
    // Certificates for what the student declared on the form
    if (application?.personalDetails?.hasDisability && getConfigDoc('disability_certificate')) {
        requiredDocs.push(getConfigDoc('disability_certificate'));
    }
    if (application?.personalDetails?.isExServiceman && getConfigDoc('ex_serviceman_certificate')) {
        requiredDocs.push(getConfigDoc('ex_serviceman_certificate'));
    }
    
    // Check conditional documents for free admission
    if (application && application.courseDetails && application.courseDetails.admissionType === 'free') {
        const cat = application.personalDetails?.category || 'General';
        const getOptionalDoc = (key) => documentRequirements.optional.find(d => d.key === key);
        
        if (['SC', 'ST'].includes(cat)) {
            const casteDoc = getOptionalDoc('caste_certificate');
            if (casteDoc) requiredDocs.push(casteDoc);
            
            const incomeDoc = getOptionalDoc('income_certificate');
            if (incomeDoc) requiredDocs.push(incomeDoc);
            
            const residentDoc = getOptionalDoc('resident_certificate');
            if (residentDoc) requiredDocs.push(residentDoc);
        } else if (['General', 'OBC'].includes(cat)) {
            const casteDoc = getOptionalDoc('caste_certificate');
            if (casteDoc) requiredDocs.push(casteDoc);
            
            const incomeDoc = getOptionalDoc('income_certificate');
            if (incomeDoc) requiredDocs.push(incomeDoc);
            
            const residentDoc = getOptionalDoc('resident_certificate');
            if (residentDoc) requiredDocs.push(residentDoc);
            
            // For General/OBC, check if EITHER a PM Kisan OR CM Kisan number is given (older applications may have the certificate uploaded instead)
            let hasKisan = false;
            let uploadedDocsArr = [];
            if (Array.isArray(documents)) {
                uploadedDocsArr = documents;
            } else if (documents && typeof documents === 'object') {
                uploadedDocsArr = Object.entries(documents).map(([key, doc]) => ({ documentType: key, filePath: doc.filePath || doc.url || doc.downloadUrl }));
            }
            // Accept both the config keys (*_enrollment) and the older short keys
            const hasPM = !!application.personalDetails?.pmKisanNumber || uploadedDocsArr.some(d => d && ['pm_kisan', 'pm_kisan_enrollment'].includes(d.documentType) && d.filePath);
            const hasCM = !!application.personalDetails?.cmKisanNumber || uploadedDocsArr.some(d => d && ['cm_kisan', 'cm_kisan_enrollment'].includes(d.documentType) && d.filePath);
            
            if (!hasPM && !hasCM) {
                errors.push(`Missing required detail: EITHER PM Kisan Number OR CM Kisan Number is mandatory for Free Education (${cat})`);
                missingKisanNumber = true;
            }
        }
    }
    
    // Handle both array and object formats
    let uploadedDocs = [];
    if (Array.isArray(documents)) {
        uploadedDocs = documents || [];
    } else if (documents && typeof documents === 'object') {
        // Convert object format to array format
        uploadedDocs = Object.entries(documents)
            .map(([docType, doc]) => {
                if (!doc || (!doc.downloadUrl && !doc.url && !doc.filePath)) {
                    return null;
                }
                return {
                    documentType: docType,
                    fileName: doc.name || doc.fileName || 'uploaded',
                    filePath: doc.downloadUrl || doc.url || doc.filePath || '',
                    fileSize: doc.size || doc.fileSize || 0,
                    uploadedAt: doc.uploadedAt || new Date()
                };
            })
            .filter(doc => doc && doc.filePath);
    }

    requiredDocs.forEach(reqDoc => {
        const uploadedDoc = uploadedDocs.find(doc => doc.documentType === reqDoc.key);

        if (!uploadedDoc || !uploadedDoc.filePath) {
            errors.push(`Missing required document: ${reqDoc.label}`);
            missing.push({ key: reqDoc.key, label: reqDoc.label });
        } else {
            // Validate file format
            const fileExtension = uploadedDoc.fileName?.split('.').pop()?.toLowerCase();
            if (fileExtension && reqDoc.allowedFormats && !reqDoc.allowedFormats.includes(fileExtension)) {
                errors.push(`${reqDoc.label}: Invalid file format. Allowed: ${reqDoc.allowedFormats.join(', ')}`);
            }

            // Validate file size
            if (uploadedDoc.fileSize && reqDoc.maxSize && uploadedDoc.fileSize > reqDoc.maxSize) {
                errors.push(`${reqDoc.label}: File size too large. Maximum: ${Math.round(reqDoc.maxSize / (1024 * 1024))}MB`);
            }

            // Check document age if required
            if (reqDoc.validation && reqDoc.validation.checkDate && reqDoc.validation.maxAge) {
                const docDate = uploadedDoc.uploadedAt || new Date();
                const ageInYears = (new Date() - new Date(docDate)) / (1000 * 60 * 60 * 24 * 365);
                if (ageInYears > reqDoc.validation.maxAge) {
                    warnings.push(`${reqDoc.label}: Document is older than ${reqDoc.validation.maxAge} year(s). Please ensure it's recent.`);
                }
            }
        }
    });

    // Previous qualifications the course needs: any one marksheet/certificate slot of that level
    requiredQualifications(options.admissionLevel).forEach(level => {
        const keys = QUALIFICATION_DOCUMENTS[level] || [];
        const hasOne = keys.some(key => uploadedDocs.some(doc => doc.documentType === key && doc.filePath));
        if (!hasOne && keys.length) {
            const label = `${QUALIFICATION_LABELS[level]} marksheet / certificate`;
            errors.push(`Missing required document: ${label}`);
            missing.push({ key: keys[0], label });
        }
    });

    return { errors, warnings, missing, missingKisanNumber };
};

const calculateDocumentUploadStatus = (documents) => {
    const uploadedDocs = documents || [];
    const requiredDocs = documentRequirements.required;
    const optionalDocs = documentRequirements.optional;

    const status = {
        required: {
            total: requiredDocs.length,
            uploaded: 0,
            missing: []
        },
        optional: {
            total: optionalDocs.length,
            uploaded: 0,
            available: []
        },
        custom: {
            uploaded: uploadedDocs.filter(doc => doc.isCustom).length,
            maxAllowed: documentRequirements.custom.maxCustomDocuments
        },
        overall: {
            isComplete: false,
            progress: 0
        }
    };

    // Check required documents
    requiredDocs.forEach(reqDoc => {
        const uploaded = uploadedDocs.find(doc => doc.documentType === reqDoc.key);
        if (uploaded) {
            status.required.uploaded++;
        } else {
            status.required.missing.push(reqDoc.label);
        }
    });

    // Check optional documents
    optionalDocs.forEach(optDoc => {
        const uploaded = uploadedDocs.find(doc => doc.documentType === optDoc.key);
        if (uploaded) {
            status.optional.uploaded++;
            status.optional.available.push(optDoc.label);
        }
    });

    // Calculate overall status
    status.overall.isComplete = status.required.uploaded === status.required.total;
    status.overall.progress = Math.round((status.required.uploaded / status.required.total) * 100);

    return status;
};

// Create application
const createApplication = async (req, res) => {
    try {
        const {
            personalDetails,
            contactDetails,
            courseDetails,
            guardianDetails,
            financialDetails = {},
            referralCode,
            password,
            isReferral,
            academicQualifications,
            undertaking,
        } = req.body;
        const finalAcademicQualifications = cleanAcademicQualifications(academicQualifications);

        if (await isInactiveCollegeSelection(courseDetails?.selectedCollege)) {
            return res.status(400).json({ success: false, message: INACTIVE_COLLEGE_MESSAGE });
        }
        if (await isInactiveCourseSelection(courseDetails?.selectedCollege, courseDetails?.selectedCourse)) {
            return res.status(400).json({ success: false, message: INACTIVE_COURSE_MESSAGE });
        }

        // Handle referral code if provided - search both User AND Admin models
        let referralInfo = {};
        if (referralCode) {
            const codeToSearch = referralCode.toLowerCase().trim();
            // First check Users (agents/students)
            let referrer = await User.findOne({
                $or: [
                    { referralCode: codeToSearch },
                    { referralCode: referralCode }
                ]
            });
            // If not found in Users, check Admins (staff/super_admin)
            if (!referrer) {
                const Admin = require('../models/Admin');
                referrer = await Admin.findOne({
                    $or: [
                        { referralCode: codeToSearch },
                        { referralCode: referralCode }
                    ]
                });
            }
            if (referrer) {
                referralInfo = {
                    referredBy: referrer._id,
                    referralCode: referrer.referralCode || referralCode,
                    referralType: referrer.role,
                };
            }
        }

        let finalPersonalDetails = { ...personalDetails };
        let finalContactDetails = { ...contactDetails };
        let isOwnApplication = false;

        // Convert date string to Date object for personalDetails.dateOfBirth
        if (finalPersonalDetails && finalPersonalDetails.dateOfBirth) {
            finalPersonalDetails.dateOfBirth = new Date(finalPersonalDetails.dateOfBirth);
        }

        // Normalize guardian relationship to valid enum value
        const validRelationships = ['Father', 'Mother', 'Brother', 'Sister', 'Uncle', 'Aunt', 'Grandfather', 'Grandmother', 'Other'];
        let normalizedGuardianDetails = guardianDetails || {};
        if (normalizedGuardianDetails.relationship && !validRelationships.includes(normalizedGuardianDetails.relationship)) {
            console.warn(`Invalid guardian relationship "${normalizedGuardianDetails.relationship}", defaulting to "Other"`);
            normalizedGuardianDetails = {
                ...normalizedGuardianDetails,
                relationship: 'Other'
            };
        }

        // --- STUDENT PATH ---
        // For students, first check if a DRAFT already exists (created at registration).
        // If yes → this IS their own application. Update it and return.
        // If no DRAFT exists → this is a first-time submission from student as referral for someone else.
        if (req.user.role === 'student') {
            let existingStudentDraft = null;
            if (!isReferral) {
                existingStudentDraft = await StudentApplication.findOne({
                    user: req.user._id,
                    status: 'DRAFT'
                });
            }

            if (existingStudentDraft) {
                // This is the student's own application (the DRAFT created at registration).
                isOwnApplication = true;
                console.log(`Student ${req.user._id}: found own DRAFT ${existingStudentDraft._id}. Updating.`);

                existingStudentDraft.personalDetails = finalPersonalDetails;
                existingStudentDraft.contactDetails = finalContactDetails;
                existingStudentDraft.courseDetails = await enrichCourseDetails(courseDetails);
                existingStudentDraft.guardianDetails = normalizedGuardianDetails;
                if (finalAcademicQualifications) existingStudentDraft.academicQualifications = finalAcademicQualifications;
                if (undertaking) existingStudentDraft.undertaking = mergeUndertaking(existingStudentDraft.undertaking, undertaking, req.user);
                existingStudentDraft.isOwnApplication = true;
                if (financialDetails) existingStudentDraft.financialDetails = financialDetails;
                
                const fees = await calculateTotalFees(courseDetails, finalPersonalDetails?.category);
                if (!existingStudentDraft.financialStatus) {
                    existingStudentDraft.financialStatus = { totalFees: fees, dueAmount: fees };
                } else {
                    existingStudentDraft.financialStatus.totalFees = fees;
                    existingStudentDraft.financialStatus.dueAmount = fees - (existingStudentDraft.financialStatus.paidAmount || 0);
                }
                
                // Preserve original referralInfo from registration; don't overwrite unless explicitly passed
                if (referralCode && referralInfo && referralInfo.referralCode) {
                    existingStudentDraft.referralInfo = referralInfo;
                }

                await existingStudentDraft.save();
                await existingStudentDraft.populate('user', 'fullName email phoneNumber');

                return res.status(200).json({
                    success: true,
                    message: 'Draft application updated successfully',
                    data: existingStudentDraft,
                });
            } else {
                // No DRAFT found — student is submitting a referral form for someone else
                isOwnApplication = false;

                // Auto-apply the student's own referral code if not explicitly passed
                if (!referralInfo.referralCode) {
                    const userDoc = await User.findById(req.user._id);
                    if (userDoc && userDoc.referralCode) {
                        referralInfo = {
                            referredBy: userDoc._id,
                            referralCode: userDoc.referralCode,
                            referralType: userDoc.role,
                        };
                    }
                }
            }
        }

        // Auto-apply agent/staff's own referral code if they are submitting from their dashboard
        if (req.user.role !== 'student' && (!referralInfo || !referralInfo.referralCode)) {
            let userDoc = await User.findById(req.user._id);
            if (!userDoc) {
                const Admin = require('../models/Admin');
                userDoc = await Admin.findById(req.user._id);
            }
            if (userDoc && userDoc.referralCode) {
                referralInfo = {
                    referredBy: userDoc._id,
                    referralCode: userDoc.referralCode,
                    referralType: userDoc.role,
                };
            }
        }

        // --- AGENT/STAFF PATH --- Check for existing DRAFT by submittedBy + identifier
        let existingDraft = null;
        try {
            if (req.user.role !== 'student') {
                let agentQuery = { status: 'DRAFT', submittedBy: req.user._id };
                if (finalPersonalDetails && finalPersonalDetails.aadharNumber) {
                    agentQuery['personalDetails.aadharNumber'] = finalPersonalDetails.aadharNumber;
                } else if (finalContactDetails && finalContactDetails.email) {
                    agentQuery['contactDetails.email'] = finalContactDetails.email;
                } else {
                    agentQuery = null; // Cannot reliably identify without aadhar or email
                }

                if (agentQuery) {
                    existingDraft = await StudentApplication.findOne(agentQuery);
                }

                if (existingDraft) {
                    console.log(`Found existing DRAFT for agent/staff ${req.user._id}. Updating instead of creating new.`);

                    existingDraft.personalDetails = finalPersonalDetails;
                    existingDraft.contactDetails = finalContactDetails;
                    existingDraft.courseDetails = await enrichCourseDetails(courseDetails);
                    existingDraft.guardianDetails = normalizedGuardianDetails;
                    if (finalAcademicQualifications) existingDraft.academicQualifications = finalAcademicQualifications;
                    if (undertaking) existingDraft.undertaking = mergeUndertaking(existingDraft.undertaking, undertaking, req.user);
                    if (financialDetails) existingDraft.financialDetails = financialDetails;
                    if (referralInfo && referralInfo.referralCode) existingDraft.referralInfo = referralInfo;

                    const fees = await calculateTotalFees(courseDetails, finalPersonalDetails?.category);
                    if (!existingDraft.financialStatus) {
                        existingDraft.financialStatus = { totalFees: fees, dueAmount: fees };
                    } else {
                        existingDraft.financialStatus.totalFees = fees;
                        existingDraft.financialStatus.dueAmount = fees - (existingDraft.financialStatus.paidAmount || 0);
                    }

                    await existingDraft.save();
                    await existingDraft.populate('user', 'fullName email phoneNumber');

                    return res.status(200).json({
                        success: true,
                        message: 'Draft application updated successfully',
                        data: existingDraft,
                    });
                }
            }
        } catch (err) {
            console.error('Error checking for existing draft:', err);
        }

        // Determine the User ID to attach to this application
        let applicationUserId = req.user._id;

        if (req.user.role !== 'student') {
            // Find or create a student user account for agent/staff submissions
            const studentEmail = finalContactDetails?.email?.toLowerCase()?.trim();
            const studentPhone = finalContactDetails?.mobile?.trim();
            const studentName = finalPersonalDetails?.fullName || 'Student';

            let existingUser = null;
            
            if (studentEmail) {
                existingUser = await User.findOne({ email: studentEmail, role: 'student' });
            }
            if (!existingUser && studentPhone) {
                existingUser = await User.findOne({ phoneNumber: studentPhone, role: 'student' });
            }

            if (existingUser) {
                applicationUserId = existingUser._id;
            } else {
                try {
                    console.log('Creating auto-generated student account...');
                    const newStudent = new User({
                        fullName: studentName,
                        email: studentEmail || `student_${Date.now()}@swagat.odisha`,
                        password: password || 'Swagat@1926',
                        phoneNumber: studentPhone || '0000000000',
                        role: 'student',
                        createdBy: req.user._id
                    });
                    await newStudent.save();
                    applicationUserId = newStudent._id;
                    console.log('Auto-generated student account created with ID:', applicationUserId);
                } catch (userErr) {
                    console.error('Failed to auto-create student account:', userErr);
                    // If user creation fails, we still want to save the application under the agent's ID as a fallback,
                    // or we could throw an error. Let's fallback to req.user._id.
                }
            }
        }

        const initialFees = await calculateTotalFees(courseDetails, finalPersonalDetails?.category);
        
        // Create application
        const applicationData = {
            user: applicationUserId,
            personalDetails: finalPersonalDetails,
            contactDetails: finalContactDetails,
            courseDetails: await enrichCourseDetails(courseDetails),
            guardianDetails: normalizedGuardianDetails,
            academicQualifications: finalAcademicQualifications,
            undertaking: undertaking ? mergeUndertaking(null, undertaking, req.user) : undefined,
            financialDetails,
            financialStatus: {
                totalFees: initialFees,
                dueAmount: initialFees,
                paidAmount: 0
            },
            referralInfo,
            isOwnApplication,
            submittedBy: req.user._id,
            submitterRole: req.user.role || 'student',
            progress: {
                registrationComplete: true,
            },
        };

        // Generate applicationId if not provided
        if (!applicationData.applicationId) {
            const year = new Date().getFullYear().toString().substr(-2);
            const random = Math.random().toString().substr(2, 6).toUpperCase();
            applicationData.applicationId = `APP${year}${random}`;
        }

        console.log(
            "Creating application with data:",
            JSON.stringify(applicationData, null, 2)
        );

        try {
            const application = new StudentApplication(applicationData);

            console.log("Application object created, saving...");
            await application.save();
            console.log("Application saved successfully");
            await application.populate("user", "fullName email phoneNumber");

            // Real-time updates removed (Socket.IO removed)

            res.status(201).json({
                success: true,
                message: "Application created successfully",
                data: application,
            });
        } catch (error) {
            console.error("Create application error:", error);
            console.error("Error details:", {
                name: error.name,
                message: error.message,
                stack: error.stack,
                code: error.code,
            });

            // Handle duplicate Aadhaar (Mongo duplicate key)
            if (error && error.code === 11000) {
                const aadhar =
                    error.keyValue?.["personalDetails.aadharNumber"] ||
                    error.keyValue?.aadharNumber ||
                    undefined;
                return res.status(409).json({
                    success: false,
                    message: "Aadhaar number already exists. Please use a different Aadhaar or search the existing application.",
                    error: process.env.NODE_ENV === "development" ? error.message : "Duplicate key",
                    key: error.keyValue,
                    aadharNumber: aadhar,
                });
            }

            res.status(500).json({
                success: false,
                message: "Failed to create application",
                error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
            });
        }
    } catch (error) {
        console.error("Create application error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to create application",
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
        });
    }
};

// Update application
const updateApplication = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const updateData = req.body;

        const application = await StudentApplication.findOne({
            applicationId,
            user: req.user._id,
        });

        if (!application) {
            return res.status(404).json({
                success: false,
                message: "Application not found",
            });
        }

        // Update application data
        Object.keys(updateData).forEach((key) => {
            if (updateData[key] !== undefined) {
                application[key] = updateData[key];
            }
        });

        await application.save();

        // Real-time updates removed (Socket.IO removed)

        res.status(200).json({
            success: true,
            message: "Application updated successfully",
            data: application,
        });
    } catch (error) {
        console.error("Update application error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to update application",
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
        });
    }
};

// Save draft
const saveDraft = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { data, stage } = req.body;
        let appDoc = await StudentApplication.findOne({
            applicationId,
            user: req.user._id,
        });

        // Fallback for agents saving draft on behalf of students
        if (!appDoc && req.user.role !== 'student') {
            appDoc = await StudentApplication.findOne({ 
                applicationId,
                $or: [
                    { submittedBy: req.user._id },
                    // Admins and staff can technically edit any draft if needed
                    ...(req.user.role === 'super_admin' || req.user.role === 'staff' ? [{}] : [])
                ]
            });
        }

        if (!appDoc) {
            return res.status(404).json({
                success: false,
                message: "Application not found",
            });
        }

        // Edit lock: only Super Admin can edit once review has started
        if (!canEditApplication(req.user.role, appDoc.status, hasPower(req.user, 'edit_any_status'))) {
            return res.status(403).json({
                success: false,
                message: editLockedMessage(appDoc.status),
            });
        }

        // Status and fees are never set through a draft save (they have their own endpoints)
        if (data && req.user.role !== 'super_admin') {
            delete data.status;
            delete data.financialStatus;
        }

        // Update application data
        if (data) {
            // Convert date strings to Date objects for personalDetails
            if (data.personalDetails) {
                if (data.personalDetails.dateOfBirth) {
                    data.personalDetails.dateOfBirth = new Date(data.personalDetails.dateOfBirth);
                }
            }

            if (data.courseDetails && await isInactiveCollegeSelection(data.courseDetails.selectedCollege, appDoc.courseDetails?.selectedCollege)) {
                return res.status(400).json({ success: false, message: INACTIVE_COLLEGE_MESSAGE });
            }
            if (data.courseDetails && await isInactiveCourseSelection(data.courseDetails.selectedCollege || appDoc.courseDetails?.selectedCollege, data.courseDetails.selectedCourse, appDoc.courseDetails?.selectedCourse)) {
                return res.status(400).json({ success: false, message: INACTIVE_COURSE_MESSAGE });
            }

            Object.keys(data).forEach((key) => {
                if (data[key] !== undefined) {
                    // Special handling: normalize documents from frontend SimpleDocumentUpload (Cloudinary-backed)
                    if (key === 'documents' && data.documents && typeof data.documents === 'object' && !Array.isArray(data.documents)) {
                        const normalizedDocs = Object.entries(data.documents).map(([docType, doc]) => {
                            // Validate document data before processing
                            if (!doc || (!doc.downloadUrl && !doc.url && !doc.filePath)) {
                                console.warn(`Invalid document data for type ${docType}:`, doc);
                                return null;
                            }

                            return {
                                documentType: docType,
                                fileName: doc.name || doc.fileName || 'uploaded',
                                filePath: doc.downloadUrl || doc.url || doc.filePath || '',
                                storageType: 'cloudinary',
                                cloudinaryPublicId: doc.cloudinaryPublicId || doc.public_id || doc.cloudinaryPublicId || undefined,
                                fileSize: doc.size || doc.fileSize || 0,
                                mimeType: doc.type || doc.mimeType || 'application/octet-stream',
                                status: 'PENDING',
                                uploadedAt: new Date()
                            };
                        }).filter(d => d && d.filePath && d.filePath.trim() !== '');

                        // Only update documents if we have valid ones
                        if (normalizedDocs.length > 0) {
                            appDoc.documents = normalizedDocs;
                            console.log(`Updated ${normalizedDocs.length} documents for application ${applicationId}`);
                        } else {
                            console.warn(`No valid documents found for application ${applicationId}`);
                        }
                    } else if (key === 'courseDetails') {
                        // Keep the stored admission type when the payload omits it (some callers send partial courseDetails)
                        appDoc.courseDetails = normalizeAdmissionType(data.courseDetails, appDoc.courseDetails?.admissionType);
                    } else if (key === 'undertaking') {
                        appDoc.undertaking = mergeUndertaking(appDoc.undertaking, data.undertaking, req.user);
                    } else if (key === 'academicQualifications') {
                        appDoc.academicQualifications = cleanAcademicQualifications(data.academicQualifications);
                    } else {
                        appDoc[key] = data[key];
                    }
                }
            });
            
            if (data.courseDetails) {
                const fees = await calculateTotalFees(appDoc.courseDetails, appDoc.personalDetails?.category);
                if (!appDoc.financialStatus) {
                    appDoc.financialStatus = { totalFees: fees, dueAmount: fees };
                } else {
                    appDoc.financialStatus.totalFees = fees;
                    appDoc.financialStatus.dueAmount = fees - (appDoc.financialStatus.paidAmount || 0);
                }
            }
        }

        if (stage) {
            appDoc.currentStage = stage;
        }

        await appDoc.save();

        // Real-time updates removed (Socket.IO removed)

        res.status(200).json({
            success: true,
            message: "Draft saved successfully",
            data: appDoc,
        });
    } catch (error) {
        if (error.code === "SEATS_FULL") return res.status(409).json({ success: false, message: error.message });
        console.error("Save draft error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to save draft",
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
        });
    }
};

// Submit application
const submitApplication = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { termsAccepted } = req.body;
        let application = await StudentApplication.findOne({
            applicationId,
            user: req.user._id,
        });

        // Fallback for agents submitting on behalf of students
        if (!application && req.user.role !== 'student') {
            application = await StudentApplication.findOne({
                applicationId,
                submittedBy: req.user._id,
            });
        }

        if (!application) {
            return res.status(404).json({
                success: false,
                message: "Application not found",
            });
        }

        // Validate that application is not already submitted/reviewed
        if (application.status === 'SUBMITTED' || application.status === 'UNDER_REVIEW' || application.status === 'APPROVED') {
            return res.status(400).json({
                success: false,
                message: `Application is already ${application.status.toLowerCase()}`,
            });
        }

        // Validate required fields before submission
        const requiredFields = ['personalDetails', 'contactDetails', 'courseDetails', 'guardianDetails'];
        const missingFields = requiredFields.filter(field => !application[field] || Object.keys(application[field]).length === 0);

        if (missingFields.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Missing required fields: ${missingFields.join(', ')}`,
            });
        }

        // OTR number is mandatory for free admission
        if (application.courseDetails?.admissionType === 'free' && !application.personalDetails?.otrNumber) {
            return res.status(400).json({
                success: false,
                message: 'OTR Number is mandatory for free admission',
            });
        }

        // Normalize documents to array format if needed
        let documentsArray = application.documents || [];
        if (!Array.isArray(documentsArray) && typeof documentsArray === 'object') {
            documentsArray = Object.entries(documentsArray)
                .map(([docType, doc]) => {
                    if (!doc || (!doc.downloadUrl && !doc.url && !doc.filePath)) {
                        return null;
                    }
                    return {
                        documentType: docType,
                        fileName: doc.name || doc.fileName || 'uploaded',
                        filePath: doc.downloadUrl || doc.url || doc.filePath || '',
                        fileSize: doc.size || doc.fileSize || 0,
                        uploadedAt: doc.uploadedAt || new Date()
                    };
                })
                .filter(doc => doc && doc.filePath);
        }

        // Previous qualifications the course needs must be filled in (page 3 of the PDF)
        const admissionLevel = await getAdmissionLevel(application);
        const enteredLevels = new Set((application.academicQualifications || []).map(q => q.level));
        const missingLevels = requiredQualifications(admissionLevel).filter(level => !enteredLevels.has(level));
        if (missingLevels.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Add the marks of these previous qualifications: ${missingLevels.map(l => QUALIFICATION_LABELS[l]).join(', ')}`,
            });
        }

        // Undertaking: the student's photo and signature on their own application; an agent also adds their own
        const u = application.undertaking || {};
        const ownApplication = req.user.role === 'student' && String(application.user) === String(req.user._id);
        if ((ownApplication || req.user.role === 'agent') && (!u.studentPhotoUrl || !u.studentSignatureUrl)) {
            return res.status(400).json({
                success: false,
                message: "Take the student's photo and add the student's signature in the Undertaking section before submitting",
            });
        }
        if (req.user.role === 'agent' && (!u.agentPhotoUrl || !u.agentSignatureUrl)) {
            return res.status(400).json({
                success: false,
                message: 'Take your photo and add your signature in the Undertaking section before submitting',
            });
        }

        // Validate document requirements
        const documentValidation = validateDocumentRequirements(documentsArray, application, { admissionLevel });
        if (documentValidation.errors.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Cannot submit application without all mandatory documents',
                errors: documentValidation.errors,
                warnings: documentValidation.warnings
            });
        }

        // Validate terms acceptance
        if (!termsAccepted) {
            return res.status(400).json({
                success: false,
                message: "You must accept the terms and conditions to submit the application",
            });
        }

        // Update application status to SUBMITTED
        application.status = "SUBMITTED";
        application.currentStage = "SUBMITTED";
        application.submittedAt = new Date();
        application.termsAccepted = termsAccepted;
        application.termsAcceptedAt = new Date();
        
        // Add workflow history entry
        application.workflowHistory.push({
            stage: 'SUBMITTED',
            status: 'SUBMITTED',
            updatedBy: req.user._id,
            action: 'SUBMIT',
            remarks: 'Application submitted successfully',
            timestamp: new Date()
        });

        application.lastModified = new Date();
        await application.save();

        // Real-time updates removed (Socket.IO removed)

        res.status(200).json({
            success: true,
            message: "Application submitted successfully",
            data: {
                applicationId: application.applicationId,
                status: application.status,
                submittedAt: application.submittedAt,
                documentsCount: application.documents?.length || 0
            },
        });
    } catch (error) {
        if (error.code === "SEATS_FULL") return res.status(409).json({ success: false, message: error.message });
        console.error("Submit application error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to submit application",
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
        });
    }
};

// Get application
const getApplication = async (req, res) => {
    try {
        const { applicationId } = req.params;

        const query = { user: req.user._id };
        
        if (applicationId) {
            query.applicationId = applicationId;
        } else if (req.user.role !== 'student') {
            // Agents/staff shouldn't auto-load their last created application when starting a new registration
            return res.status(404).json({
                success: false,
                message: "No specific application requested. Start fresh.",
            });
        }

        const application = await StudentApplication.findOne(query)
            .sort({ createdAt: -1 })
            .populate("user", "fullName email phoneNumber")
            .populate("courseDetails.campus", "name type location");

        if (!application) {
            return res.status(404).json({
                success: false,
                message: "Application not found",
            });
        }

        res.status(200).json({
            success: true,
            data: application,
        });
    } catch (error) {
        console.error("Get application error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to get application",
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
        });
    }
};

// Get user applications
const getUserApplications = async (req, res) => {
    try {
        const applications = await StudentApplication.find({
            user: req.user._id,
        })
            .populate("user", "fullName email phoneNumber")
            .populate("submittedBy", "fullName email role")
            .populate("courseDetails.campus", "name type location")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            data: applications,
        });
    } catch (error) {
        console.error("Get user applications error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to get applications",
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
        });
    }
};

// Get applications submitted by current user (for agents/staff)
const getSubmittedApplications = async (req, res) => {
    try {
        const applications = await StudentApplication.find({
            submittedBy: req.user._id,
        })
            .populate("user", "fullName email phoneNumber")
            .populate("submittedBy", "fullName email role")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            data: applications,
        });
    } catch (error) {
        console.error("Get submitted applications error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to get submitted applications",
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error',
        });
    }
};

// Placeholder functions for missing routes
const updateApplicationStage = async (req, res) => {
    res.status(501).json({
        success: false,
        message: "Function not implemented (Socket.IO removed)"
    });
};

const generateApplicationPDF = async (req, res) => {
    try {
        const { applicationId } = req.params;

        const application = await StudentApplication.findOne({ applicationId })
            .populate('user', 'fullName email phoneNumber');

        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found'
            });
        }

        // Validate mandatory documents before PDF generation
        const documentValidation = validateDocumentRequirements(application.documents, application, { admissionLevel: await getAdmissionLevel(application) });
        if (documentValidation.errors.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Cannot generate PDF without all mandatory documents',
                errors: documentValidation.errors,
                warnings: documentValidation.warnings
            });
        }

        // Resolve institutionName for any legacy applications missing it
        if (application.courseDetails?.selectedCollege && !application.courseDetails?.institutionName) {
            const enriched = await enrichCourseDetails(application.courseDetails);
            if (enriched.institutionName) {
                application.courseDetails = enriched;
                // Persist back so next time we don't have to re-query
                await StudentApplication.updateOne(
                    { _id: application._id },
                    { $set: { 'courseDetails.institutionName': enriched.institutionName } }
                );
            }
        }

        const result = await PDFGenerator.generateCombinedPDF(application);

        // Persist combined PDF url for quick access
        application.combinedPdfUrl = `/uploads/processed/${result.fileName}`;
        application.progress.applicationPdfGenerated = true;
        await application.save();

        return res.status(200).json({
            success: true,
            message: 'Application PDF generated successfully',
            data: {
                fileName: result.fileName,
                filePath: result.filePath,
                url: application.combinedPdfUrl
            }
        });
    } catch (error) {
        console.error('Generate application PDF error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to generate application PDF',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

const downloadApplicationPDF = async (req, res) => {
    try {
        const { applicationId } = req.params;

        const application = await StudentApplication.findOne({ applicationId });
        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        if (!application.combinedPdfUrl) {
            return res.status(400).json({ success: false, message: 'PDF not generated yet' });
        }

        // Serve the generated file from uploads/processed
        const filePath = path.join(__dirname, '..', application.combinedPdfUrl);
        return res.download(filePath);
    } catch (error) {
        console.error('Download application PDF error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to download application PDF',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

const getApplicationsByStatus = async (req, res) => {
    try {
        const { status = 'UNDER_REVIEW', page = 1, limit = 20, reviewFilter, session: sessionParam } = req.query;

        console.log('getApplicationsByStatus called with:', { status, page, limit, reviewFilter, session: sessionParam });

        // SESSION IS REQUIRED - Always filter by session
        if (!sessionParam) {
            return res.status(400).json({
                success: false,
                message: 'Session parameter is required',
                error: 'Missing session parameter'
            });
        }

        // Parse session to extract start year (e.g., "2025-26" → 2025, "26-27" → 2026)
        let startYear;
        try {
            const parts = sessionParam.split('-');
            if (parts.length !== 2) {
                throw new Error(`Invalid session format: ${sessionParam}`);
            }
            
            startYear = parseInt(parts[0], 10);
            // Handle 2-digit year format (e.g., "26-27" → 2026)
            if (startYear < 100) {
                startYear = 2000 + startYear;
            }
        } catch (error) {
            return res.status(400).json({
                success: false,
                message: `Invalid session format: ${error.message}`,
                error: process.env.NODE_ENV === "development" ? error.message : "Invalid session"
            });
        }

        // Create date range for the entire calendar year (Jan 1 to Dec 31) in UTC
        const yearStart = new Date(Date.UTC(startYear, 0, 1, 0, 0, 0, 0)); // January 1, startYear UTC
        const yearEnd = new Date(Date.UTC(startYear, 11, 31, 23, 59, 59, 999)); // December 31, startYear UTC

        // Base query - start with session filter
        const sessionDateFilter = {
            $or: [
                {
                    $and: [
                        { 'personalDetails.registrationDate': { $exists: true, $ne: null } },
                        { 'personalDetails.registrationDate': { $gte: yearStart, $lte: yearEnd } }
                    ]
                },
                {
                    $and: [
                        {
                            $or: [
                                { 'personalDetails.registrationDate': { $exists: false } },
                                { 'personalDetails.registrationDate': null }
                            ]
                        },
                        { createdAt: { $gte: yearStart, $lte: yearEnd } }
                    ]
                }
            ]
        };

        let query = { $and: [sessionDateFilter] };

        // Add status filter if not 'all' and reviewFilter is not provided
        // When reviewFilter is used, we want to see all applications regardless of status
        // (they will be filtered by document review status instead)
        if (status !== 'all' && !reviewFilter) {
            query.$and.push({ status: status.toUpperCase() });
        } else if (reviewFilter) {
            // When using reviewFilter, prioritize SUBMITTED and UNDER_REVIEW applications
            // These are the main statuses that need staff review
            // Also include APPROVED and REJECTED to show completed reviews
            // Include DRAFT only if they have documents (will be filtered by reviewFilter)
            query.$and.push({ 
                status: { 
                    $in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'DRAFT'] 
                } 
            });
            console.log('📋 Including applications with status: SUBMITTED, UNDER_REVIEW, APPROVED, REJECTED, DRAFT');
        } else {
            // No reviewFilter and status is 'all' - show all statuses except maybe DRAFT
            // But for staff review, we typically want to see submitted/review statuses
            query.$and.push({ 
                status: { 
                    $in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'COMPLETION_REQUESTED', 'COMPLETE'] 
                } 
            });
        }

        // Get all applications first, then filter by document review status
        console.log('🔍 Query being executed:', JSON.stringify(query, null, 2));
        let applications = await StudentApplication.find(query)
            .populate('user', 'fullName email phoneNumber')
            .populate('referralInfo.referredBy', 'firstName lastName referralCode')
            .populate('assignedAgent', 'firstName lastName referralCode')
            .sort({ createdAt: -1 });

        console.log(`📊 Found ${applications.length} applications matching session and status filters`);
        console.log(`📋 Application statuses:`, applications.map(app => ({ id: app._id, status: app.status, name: app.personalDetails?.fullName })));

        // Apply document review filtering (treat PENDING and NOT_VERIFIED as not reviewed)
        if (reviewFilter) {
            console.log(`🔍 Filtering applications by reviewFilter: ${reviewFilter}`);
            console.log(`📊 Total applications before reviewFilter: ${applications.length}`);

            applications = applications.filter(app => {
                const documents = app.documents || [];
                const totalDocs = documents.length;
                // Treat undefined, null, 'PENDING', and 'NOT_VERIFIED' as not reviewed
                const reviewedDocs = documents.filter(doc => {
                    const status = doc.status;
                    return status && status !== 'PENDING' && status !== 'NOT_VERIFIED';
                }).length;
                const approvedDocs = documents.filter(doc => doc.status === 'APPROVED').length;
                const rejectedDocs = documents.filter(doc => doc.status === 'REJECTED').length;

                console.log(`Checking application ${app._id}:`, {
                    appStatus: app.status,
                    totalDocs, reviewedDocs, approvedDocs, rejectedDocs,
                    documents: documents.map(d => ({ type: d.documentType, status: d.status })),
                    allDocumentStatuses: documents.map(d => d.status),
                    uniqueStatuses: [...new Set(documents.map(d => d.status))]
                });

                let matches = false;
                
                // Check if application matches the document review filter
                switch (reviewFilter) {
                    case 'not_reviewed':
                        // Include applications that haven't been reviewed (either no documents or documents not reviewed)
                        matches = totalDocs === 0 || (totalDocs > 0 && reviewedDocs === 0);
                        break;
                    case 'partially_reviewed':
                        matches = totalDocs > 0 && reviewedDocs > 0 && reviewedDocs < totalDocs;
                        break;
                    case 'all_approved':
                        matches = totalDocs > 0 && reviewedDocs === totalDocs && rejectedDocs === 0;
                        break;
                    case 'has_rejected':
                        matches = rejectedDocs > 0;
                        break;
                    case 'no_documents':
                        matches = totalDocs === 0;
                        break;
                    default:
                        matches = true;
                }

                // Special handling: If application is UNDER_REVIEW, ensure it's always visible
                // If it doesn't match the current filter based on document status, 
                // include it in "not_reviewed" tab as a fallback to ensure visibility
                if (!matches && app.status === 'UNDER_REVIEW') {
                    if (reviewFilter === 'not_reviewed') {
                        matches = true;
                        console.log(`✅ Including UNDER_REVIEW application ${app._id} in 'not_reviewed' tab (fallback to ensure visibility)`);
                    }
                }

                console.log(`Application ${app._id} (status: ${app.status}) ${matches ? 'MATCHES' : 'DOES NOT MATCH'} filter ${reviewFilter}`);

                return matches;
            });

            console.log(`✅ Total applications after reviewFilter: ${applications.length}`);
            if (applications.length === 0) {
                console.log('⚠️ No applications match the reviewFilter criteria');
                console.log('💡 This might mean:');
                console.log('   - No applications have documents matching the filter');
                console.log('   - All documents are in a different review state');
                console.log('   - Applications exist but documents are not in the expected state');
            }
        } else {
            console.log(`📋 No reviewFilter applied, showing all ${applications.length} applications`);
        }

        // Apply pagination
        const total = applications.length;
        const startIndex = (page - 1) * limit;
        const endIndex = startIndex + limit;
        applications = applications.slice(startIndex, endIndex);

        // Calculate document review statistics for each application
        const applicationsWithStats = applications.map(app => {
            const documents = app.documents || [];
            const totalDocs = documents.length;
            const reviewedDocs = documents.filter(doc => doc.status && doc.status !== 'PENDING' && doc.status !== 'NOT_VERIFIED').length;
            const approvedDocs = documents.filter(doc => doc.status === 'APPROVED').length;
            const rejectedDocs = documents.filter(doc => doc.status === 'REJECTED').length;
            const pendingDocs = documents.filter(doc => doc.status === 'PENDING').length;

            // Determine document review status. The application's own status/currentStage are
            // returned exactly as stored: transitions are persisted by the document review,
            // start-review, approve and reject handlers, and re-deriving them here made the
            // Under Review / Approved / Rejected counters and tabs disagree with the database.
            let reviewStatus = 'not_reviewed';
            if (totalDocs === 0) {
                reviewStatus = 'no_documents';
            } else if (reviewedDocs === totalDocs) {
                if (rejectedDocs === 0) {
                    reviewStatus = 'all_approved';
                } else if (approvedDocs === 0) {
                    reviewStatus = 'all_rejected';
                } else {
                    reviewStatus = 'mixed_results';
                }
            } else if (reviewedDocs > 0) {
                reviewStatus = 'partially_reviewed';
            }

            return {
                ...app.toObject(),
                documentStats: {
                    total: totalDocs,
                    reviewed: reviewedDocs,
                    approved: approvedDocs,
                    rejected: rejectedDocs,
                    pending: pendingDocs,
                    reviewProgress: totalDocs > 0 ? Math.round((reviewedDocs / totalDocs) * 100) : 0,
                    reviewStatus
                }
            };
        });

        console.log(`✅ Returning ${applicationsWithStats.length} applications to frontend`);
        console.log(`📊 Response summary:`, {
            total: applicationsWithStats.length,
            reviewFilter: reviewFilter || 'none',
            status: status,
            session: sessionParam
        });

        return res.status(200).json({
            success: true,
            data: {
                applications: applicationsWithStats,
                pagination: {
                    current: parseInt(page),
                    pages: Math.ceil(total / limit),
                    total
                },
                filters: {
                    session: sessionParam,
                    status: status,
                    reviewFilter: reviewFilter || null
                }
            }
        });
    } catch (error) {
        console.error('Get applications by status error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to get applications',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

const approveApplication = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { remarks } = req.body;

        const application = await StudentApplication.findOne({ applicationId })
            .populate('user', 'fullName email phoneNumber')
            .populate('submittedBy', 'fullName email phoneNumber')
            .populate('assignedAgent', 'fullName email phoneNumber');

        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        // Validate application status before approval
        if (application.status === 'APPROVED') {
            return res.status(400).json({
                success: false,
                message: 'Application is already approved'
            });
        }

        if (application.status === 'REJECTED') {
            return res.status(400).json({
                success: false,
                message: 'Cannot approve a rejected application'
            });
        }

        // Validate that application has required documents
        const documents = application.documents || [];
        if (documents.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Cannot approve application: No documents uploaded'
            });
        }

        // Check if all documents are approved
        const documentCounts = application.reviewStatus?.documentCounts || { total: 0, approved: 0, rejected: 0, pending: 0 };
        if (documentCounts.total > 0 && documentCounts.approved !== documentCounts.total) {
            return res.status(400).json({
                success: false,
                message: `Cannot approve application: Only ${documentCounts.approved}/${documentCounts.total} documents are approved. All documents must be approved before final approval.`
            });
        }

        // Validate that all required verification steps are completed
        const reviewStatus = application.reviewStatus || {};
        if (!reviewStatus.documentsVerified) {
            return res.status(400).json({
                success: false,
                message: 'Cannot approve application: Document verification not completed'
            });
        }

        // Proceed with approval
        await application.approveApplication(req.user._id, remarks || 'Approved by staff');

        // Update review status
        if (!application.reviewStatus) {
            application.reviewStatus = {};
        }
        application.reviewStatus.overallApproved = true;
        application.reviewStatus.reviewedBy = req.user._id;
        application.reviewStatus.reviewedAt = new Date();
        application.reviewStatus.finalApprovalRemarks = remarks || 'Application approved by staff';

        // Add detailed review info
        application.reviewInfo = {
            reviewedBy: req.user._id,
            reviewedAt: new Date(),
            remarks: remarks || 'Application approved by staff',
            documentCounts: documentCounts,
            verificationStatus: {
                documentsVerified: reviewStatus.documentsVerified,
                personalDetailsVerified: reviewStatus.personalDetailsVerified || false,
                academicDetailsVerified: reviewStatus.academicDetailsVerified || false,
                guardianDetailsVerified: reviewStatus.guardianDetailsVerified || false,
                financialDetailsVerified: reviewStatus.financialDetailsVerified || false
            }
        };

        application.lastModified = new Date();
        await application.save();

        // Send notifications to relevant parties
        await sendApplicationStatusNotification(application, 'APPROVED', remarks || 'Application approved by staff');

        return res.status(200).json({
            success: true,
            message: 'Application approved successfully',
            data: {
                application,
                reviewInfo: application.reviewInfo,
                documentCounts: documentCounts
            }
        });
    } catch (error) {
        console.error('Approve application error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to approve application',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

const rejectApplication = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { rejectionReason, remarks } = req.body;

        const application = await StudentApplication.findOne({ applicationId })
            .populate('user', 'fullName email phoneNumber')
            .populate('submittedBy', 'fullName email phoneNumber')
            .populate('assignedAgent', 'fullName email phoneNumber');

        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        // Validate rejection reason
        if (!rejectionReason || rejectionReason.trim() === '') {
            return res.status(400).json({
                success: false,
                message: 'Rejection reason is required'
            });
        }

        await application.rejectApplication(req.user._id, rejectionReason || 'Insufficient/invalid documents', remarks);

        // Update review status with detailed rejection info
        if (!application.reviewStatus) {
            application.reviewStatus = {};
        }
        application.reviewStatus.overallApproved = false;
        application.reviewStatus.reviewedBy = req.user._id;
        application.reviewStatus.reviewedAt = new Date();
        application.reviewStatus.rejectionReason = rejectionReason;
        application.reviewStatus.rejectionRemarks = remarks || 'Application rejected by staff';

        // Add detailed review info
        application.reviewInfo = {
            reviewedBy: req.user._id,
            reviewedAt: new Date(),
            remarks: remarks || 'Application rejected by staff',
            rejectionReason: rejectionReason,
            documentCounts: application.reviewStatus?.documentCounts || { total: 0, approved: 0, rejected: 0, pending: 0 },
            verificationStatus: {
                documentsVerified: false,
                personalDetailsVerified: application.reviewStatus?.personalDetailsVerified || false,
                academicDetailsVerified: application.reviewStatus?.academicDetailsVerified || false,
                guardianDetailsVerified: application.reviewStatus?.guardianDetailsVerified || false,
                financialDetailsVerified: application.reviewStatus?.financialDetailsVerified || false
            }
        };

        application.lastModified = new Date();
        await application.save();

        // Send notifications to relevant parties
        await sendApplicationStatusNotification(application, 'REJECTED', remarks || rejectionReason || 'Application rejected by staff');

        return res.status(200).json({
            success: true,
            message: 'Application rejected successfully',
            data: application
        });
    } catch (error) {
        console.error('Reject application error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to reject application',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

const getWorkflowStats = async (req, res) => {
    try {
        const totals = await Promise.all([
            StudentApplication.countDocuments({}),
            StudentApplication.countDocuments({ status: 'UNDER_REVIEW' }),
            StudentApplication.countDocuments({ status: 'APPROVED' }),
            StudentApplication.countDocuments({ status: 'REJECTED' })
        ]);

        return res.status(200).json({
            success: true,
            data: {
                total: totals[0],
                underReview: totals[1],
                approved: totals[2],
                rejected: totals[3]
            }
        });
    } catch (error) {
        console.error('Get workflow stats error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to get workflow stats',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

const getDocumentReviewStats = async (req, res) => {
    try {
        const { session: sessionParam } = req.query;

        // SESSION IS REQUIRED - Always filter by session
        if (!sessionParam) {
            return res.status(400).json({
                success: false,
                message: 'Session parameter is required',
                error: 'Missing session parameter'
            });
        }

        // Parse session to extract start year (e.g., "2025-26" → 2025, "26-27" → 2026)
        let startYear;
        try {
            const parts = sessionParam.split('-');
            if (parts.length !== 2) {
                throw new Error(`Invalid session format: ${sessionParam}`);
            }
            
            startYear = parseInt(parts[0], 10);
            // Handle 2-digit year format (e.g., "26-27" → 2026)
            if (startYear < 100) {
                startYear = 2000 + startYear;
            }
        } catch (error) {
            return res.status(400).json({
                success: false,
                message: `Invalid session format: ${error.message}`,
                error: process.env.NODE_ENV === "development" ? error.message : "Invalid session"
            });
        }

        // Create date range for the entire calendar year (Jan 1 to Dec 31) in UTC
        const yearStart = new Date(Date.UTC(startYear, 0, 1, 0, 0, 0, 0)); // January 1, startYear UTC
        const yearEnd = new Date(Date.UTC(startYear, 11, 31, 23, 59, 59, 999)); // December 31, startYear UTC

        // Base query - start with session filter
        const sessionDateFilter = {
            $or: [
                {
                    $and: [
                        { 'personalDetails.registrationDate': { $exists: true, $ne: null } },
                        { 'personalDetails.registrationDate': { $gte: yearStart, $lte: yearEnd } }
                    ]
                },
                {
                    $and: [
                        {
                            $or: [
                                { 'personalDetails.registrationDate': { $exists: false } },
                                { 'personalDetails.registrationDate': null }
                            ]
                        },
                        { createdAt: { $gte: yearStart, $lte: yearEnd } }
                    ]
                }
            ]
        };

        // Only count SUBMITTED applications in this session to match the filtered endpoints
        const query = {
            $and: [
                sessionDateFilter,
                { status: 'UNDER_REVIEW' }
            ]
        };

        const applications = await StudentApplication.find(query)
            .select('documents status');

        let totalApplications = applications.length;
        let notReviewed = 0;
        let partiallyReviewed = 0;
        let allApproved = 0;
        let hasRejected = 0;
        let noDocuments = 0;

        applications.forEach(app => {
            const documents = app.documents || [];
            const totalDocs = documents.length;
            const reviewedDocs = documents.filter(doc => doc.status !== 'PENDING').length;
            const approvedDocs = documents.filter(doc => doc.status === 'APPROVED').length;
            const rejectedDocs = documents.filter(doc => doc.status === 'REJECTED').length;

            if (totalDocs === 0) {
                noDocuments++;
                // Applications with no documents also count as "not reviewed"
                notReviewed++;
            } else if (reviewedDocs === 0) {
                // No documents have been reviewed yet
                notReviewed++;
            } else if (reviewedDocs === totalDocs) {
                // All documents have been reviewed
                if (rejectedDocs === 0) {
                    // All documents are approved
                    allApproved++;
                } else {
                    // Has at least one rejected document
                    hasRejected++;
                }
            } else {
                // Some documents reviewed, some not
                partiallyReviewed++;
            }
        });

        console.log('Document Review Stats (SUBMITTED only):', {
            total: totalApplications,
            notReviewed,
            partiallyReviewed,
            allApproved,
            hasRejected,
            noDocuments
        });

        return res.status(200).json({
            success: true,
            data: {
                total: totalApplications,
                notReviewed,
                partiallyReviewed,
                allApproved,
                hasRejected,
                noDocuments,
                reviewProgress: totalApplications > 0 ? Math.round(((allApproved + hasRejected) / totalApplications) * 100) : 0
            }
        });
    } catch (error) {
        console.error('Get document review stats error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to get document review stats',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};


const verifyDocuments = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { decisions = [], feedbackSummary } = req.body;

        let application = await StudentApplication.findOne({ applicationId });
        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        if (!Array.isArray(decisions) || decisions.length === 0) {
            return res.status(400).json({ success: false, message: 'No document decisions provided' });
        }

        // Validate that application has documents before allowing review
        const documents = application.documents || [];
        if (documents.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Cannot review documents: No documents uploaded for this application'
            });
        }

        // Update embedded documents by documentType
        const docMap = new Map(documents.map((d) => [d.documentType, d]));
        let updatedDocuments = 0;

        console.log('📝 Processing', decisions.length, 'document decisions');

        // Build update operations for each document
        const updateOperations = {};
        
        decisions.forEach((d) => {
            const existing = docMap.get(d.documentType);
            if (existing) {
                const oldStatus = existing.status;
                console.log(`  - Updating ${d.documentType}: ${oldStatus} → ${d.status}`);
                
                // Find the index of this document in the array
                const docIndex = application.documents.findIndex(doc => doc.documentType === d.documentType);
                
                if (docIndex !== -1) {
                    // Build update path for this document
                    const basePath = `documents.${docIndex}`;
                    
                    // Update document properties using $set operator paths
                    updateOperations[`${basePath}.status`] = d.status || 'PENDING';
                    
                    // For approvals, use default remark if none provided. For rejections, require remarks.
                    if (d.status === 'APPROVED') {
                        updateOperations[`${basePath}.remarks`] = d.remarks || 'Document approved';
                    } else if (d.status === 'REJECTED') {
                        updateOperations[`${basePath}.remarks`] = d.remarks || 'Document rejected - no reason provided';
                    }
                    
                    updateOperations[`${basePath}.reviewedBy`] = req.user?._id;
                    updateOperations[`${basePath}.reviewedAt`] = new Date();
                    
                    updatedDocuments++;
                } else {
                    console.warn(`  - Document type ${d.documentType} not found in application documents array`);
                }
            } else {
                console.warn(`  - Document type ${d.documentType} not found in application`);
            }
        });

        if (updatedDocuments === 0) {
            return res.status(400).json({
                success: false,
                message: 'No valid documents found to update'
            });
        }

        console.log(`✅ Prepared updates for ${updatedDocuments} documents`);
        console.log('📝 Update operations:', JSON.stringify(updateOperations, null, 2));

        // Use findOneAndUpdate with $set to ensure nested document updates are saved
        const updatedApplication = await StudentApplication.findOneAndUpdate(
            { applicationId },
            { $set: updateOperations },
            { new: true, runValidators: true }
        );

        if (!updatedApplication) {
            return res.status(404).json({
                success: false,
                message: 'Application not found after update'
            });
        }

        // Reload the application to get the updated documents
        application = await StudentApplication.findOne({ applicationId });
        console.log('✅ Documents updated using findOneAndUpdate');
        
        // Verify the updates were saved
        console.log('📋 Document statuses after update:');
        if (application && application.documents) {
            application.documents.forEach(doc => {
                console.log(`  - ${doc.documentType}: ${doc.status} ${doc.remarks ? `(${doc.remarks.substring(0, 50)})` : ''}`);
            });
        }

        // Compute verification flags
        const allDocs = application.documents || [];
        const hasAny = allDocs.length > 0;
        const counts = allDocs.reduce((acc, d) => {
            acc.total += 1;
            if (d.status === 'APPROVED') acc.approved += 1;
            else if (d.status === 'REJECTED') acc.rejected += 1;
            else acc.pending += 1;
            return acc;
        }, { approved: 0, rejected: 0, pending: 0, total: 0 });

        const allApproved = hasAny && counts.approved === counts.total;
        const allRejected = hasAny && counts.rejected === counts.total;
        const anyReviewed = counts.approved + counts.rejected > 0;

        // Initialize reviewStatus if it doesn't exist
        if (!application.reviewStatus) {
            application.reviewStatus = {};
        }

        // Store mixed feedback summary
        if (feedbackSummary) {
            application.reviewStatus.feedbackSummary = feedbackSummary;
        }

        application.reviewStatus.documentsVerified = allApproved;
        application.reviewStatus.reviewedBy = req.user._id;
        application.reviewStatus.reviewedAt = new Date();
        application.reviewStatus.documentCounts = counts;

        // Set overall document review status
        let overallStatus;
        if (!hasAny || counts.pending === counts.total) {
            overallStatus = 'NOT_VERIFIED';
        } else if (allApproved) {
            overallStatus = 'ALL_APPROVED';
        } else if (allRejected) {
            overallStatus = 'ALL_REJECTED';
        } else if (anyReviewed) {
            overallStatus = 'PARTIALLY_APPROVED';
        } else {
            overallStatus = 'NOT_VERIFIED';
        }

        application.reviewStatus.overallDocumentReviewStatus = overallStatus;

        console.log(`Setting overall status for ${application.applicationId}:`, {
            counts,
            overallStatus,
            allApproved,
            allRejected,
            anyReviewed
        });

        // Update application status based on document review results with proper validation
        const previousStatus = application.status;
        const previousStage = application.currentStage;

        // If any document is rejected, automatically set application status to REJECTED
        if (counts.rejected > 0) {
            // Any document rejected - automatically reject the application
            application.status = 'REJECTED';
            application.currentStage = 'REJECTED';
            
            // Update review info with rejection details
            if (!application.reviewInfo) {
                application.reviewInfo = {};
            }
            application.reviewInfo.rejectionReason = `Application rejected due to ${counts.rejected} rejected document(s)`;
            application.reviewInfo.reviewedBy = req.user._id;
            application.reviewInfo.reviewedAt = new Date();
            application.reviewInfo.remarks = feedbackSummary || `Application rejected: ${counts.rejected} document(s) rejected`;
        } else if (allApproved) {
            // All documents approved - ready for final approval, stay in UNDER_REVIEW
            application.status = 'UNDER_REVIEW';
            application.currentStage = 'UNDER_REVIEW';
        } else if (anyReviewed && counts.rejected === 0) {
            // Partially reviewed but no rejections yet - stay in UNDER_REVIEW
            application.status = 'UNDER_REVIEW';
            application.currentStage = 'DOCUMENTS';
        }
        // If no documents reviewed, keep current status (should be UNDER_REVIEW)

        // Add workflow history entry for document review
        // Use REQUEST_MODIFICATION if any docs rejected, otherwise APPROVE if all approved
        const workflowAction = counts.rejected > 0 ? 'REQUEST_MODIFICATION' : 'APPROVE';

        application.workflowHistory.push({
            stage: application.currentStage,
            status: application.status,
            updatedBy: req.user._id,
            action: workflowAction,
            remarks: `Document review completed: ${counts.approved} approved, ${counts.rejected} rejected, ${counts.pending} pending`,
            timestamp: new Date()
        });

        // Update reviewStatus and application status using findOneAndUpdate
        const statusUpdateOperations = {
            'reviewStatus.documentsVerified': allApproved,
            'reviewStatus.reviewedBy': req.user._id,
            'reviewStatus.reviewedAt': new Date(),
            'reviewStatus.documentCounts': counts,
            'reviewStatus.overallDocumentReviewStatus': overallStatus,
            'lastModified': new Date()
        };
        
        // If any document is rejected, update application status to REJECTED
        if (counts.rejected > 0) {
            statusUpdateOperations.status = 'REJECTED';
            statusUpdateOperations.currentStage = 'REJECTED';
            statusUpdateOperations['reviewStatus.overallApproved'] = false;
            
            // Update review info
            if (!application.reviewInfo) {
                application.reviewInfo = {};
            }
            statusUpdateOperations['reviewInfo.rejectionReason'] = `Application rejected due to ${counts.rejected} rejected document(s)`;
            statusUpdateOperations['reviewInfo.reviewedBy'] = req.user._id;
            statusUpdateOperations['reviewInfo.reviewedAt'] = new Date();
            statusUpdateOperations['reviewInfo.remarks'] = feedbackSummary || `Application rejected: ${counts.rejected} document(s) rejected`;
        }

        if (feedbackSummary) {
            statusUpdateOperations['reviewStatus.feedbackSummary'] = feedbackSummary;
        }

        // Update status based on document review results
        // If any document is rejected, application status becomes REJECTED (already set above)
        // Otherwise, update status based on review progress
        if (counts.rejected === 0) {
            if (allApproved) {
                // All documents approved - ready for final approval, stay in UNDER_REVIEW
                statusUpdateOperations.status = 'UNDER_REVIEW';
                statusUpdateOperations.currentStage = 'UNDER_REVIEW';
            } else if (anyReviewed) {
                // Partially reviewed but no rejections - stay in UNDER_REVIEW
                statusUpdateOperations.status = 'UNDER_REVIEW';
                statusUpdateOperations.currentStage = 'DOCUMENTS';
            }
            // If no documents reviewed, keep current status (should be UNDER_REVIEW)
        }
        // If rejected > 0, status is already set to REJECTED above
        // If no documents reviewed, keep current status (should already be UNDER_REVIEW)

        // Update workflow history using $push
        const workflowHistoryEntry = {
            stage: statusUpdateOperations.currentStage || application.currentStage,
            status: statusUpdateOperations.status || application.status,
            updatedBy: req.user._id,
            action: workflowAction,
            remarks: `Document review completed: ${counts.approved} approved, ${counts.rejected} rejected, ${counts.pending} pending`,
            timestamp: new Date()
        };

        // Final update with all status changes
        const finalApplication = await StudentApplication.findOneAndUpdate(
            { applicationId },
            {
                $set: statusUpdateOperations,
                $push: { workflowHistory: workflowHistoryEntry }
            },
            { new: true, runValidators: true }
        );

        if (!finalApplication) {
            return res.status(404).json({
                success: false,
                message: 'Application not found after final update'
            });
        }

        // Reload to get the complete updated application
        application = await StudentApplication.findOne({ applicationId })
            .populate('user', 'fullName email phoneNumber')
            .populate('assignedAgent', 'fullName email phoneNumber');

        console.log('✅ Application fully updated and saved');
        console.log('📋 Final document statuses:');
        if (application && application.documents) {
            application.documents.forEach(doc => {
                console.log(`  - ${doc.documentType}: ${doc.status} ${doc.remarks ? `(${doc.remarks.substring(0, 50)})` : ''}`);
            });
        }

        // Send notification about document review status
        if (anyReviewed) {
            await sendDocumentReviewNotification(application, counts, feedbackSummary);
        }

        // Generate response message based on feedback type
        let responseMessage = 'Documents reviewed successfully';
        if (feedbackSummary) {
            responseMessage = `Documents reviewed successfully. ${feedbackSummary}`;
        } else if (counts.approved > 0 && counts.rejected > 0) {
            responseMessage = `Mixed feedback: ${counts.approved} approved, ${counts.rejected} rejected`;
        } else if (counts.approved > 0) {
            responseMessage = `All documents approved (${counts.approved})`;
        } else if (counts.rejected > 0) {
            responseMessage = `All documents rejected (${counts.rejected})`;
        }

        console.log(`✅ ${responseMessage}`);

        return res.status(200).json({
            success: true,
            message: responseMessage,
            data: {
                application,
                summary: counts,
                feedbackSummary: feedbackSummary || null,
                statusChanged: previousStatus !== application.status
            }
        });
    } catch (error) {
        console.error('Verify documents error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to verify documents',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// Fix document review status for existing applications
const fixDocumentReviewStatus = async (req, res) => {
    try {
        console.log('Starting document review status fix...');

        // Find all applications that have documents
        const applications = await StudentApplication.find({
            'documents.0': { $exists: true }
        });

        console.log(`Found ${applications.length} applications with documents`);

        for (const application of applications) {
            const documents = application.documents || [];
            const hasAny = documents.length > 0;

            const counts = documents.reduce((acc, d) => {
                acc.total += 1;
                if (d.status === 'APPROVED') acc.approved += 1;
                else if (d.status === 'REJECTED') acc.rejected += 1;
                else acc.pending += 1;
                return acc;
            }, { approved: 0, rejected: 0, pending: 0, total: 0 });

            const allApproved = hasAny && counts.approved === counts.total;
            const allRejected = hasAny && counts.rejected === counts.total;
            const anyReviewed = counts.approved + counts.rejected > 0;

            // Determine overall status
            let overallStatus;
            if (!hasAny || counts.pending === counts.total) {
                overallStatus = 'UNDER_REVIEW';
            } else if (allApproved) {
                overallStatus = 'ALL_APPROVED';
            } else if (allRejected) {
                overallStatus = 'ALL_REJECTED';
            } else if (anyReviewed) {
                overallStatus = 'PARTIALLY_APPROVED';
            } else {
                overallStatus = 'UNDER_REVIEW';
            }

            // Update the application
            application.reviewStatus = application.reviewStatus || {};
            application.reviewStatus.documentCounts = counts;
            application.reviewStatus.overallDocumentReviewStatus = overallStatus;
            application.reviewStatus.documentsVerified = allApproved;

            await application.save();

            console.log(`Updated ${application.applicationId}: ${counts.approved} approved, ${counts.rejected} rejected, ${counts.pending} pending -> ${overallStatus}`);
        }

        res.status(200).json({
            success: true,
            message: `Fixed document review status for ${applications.length} applications`,
            data: { fixedCount: applications.length }
        });
    } catch (error) {
        console.error('Error fixing document review status:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fix document review status',
            error: error.message
        });
    }
};

const generateCombinedPDF = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { selectedDocuments } = req.body || {};

        const application = await StudentApplication.findOne({ applicationId });
        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        // Get selected documents - if not provided, use all approved documents
        let documentsToMerge = [];
        const allDocuments = Array.isArray(application.documents)
            ? application.documents
            : Object.values(application.documents || {});

        if (selectedDocuments && selectedDocuments.length > 0) {
            // Filter documents based on selected IDs
            documentsToMerge = allDocuments.filter(doc =>
                selectedDocuments.includes(doc._id?.toString()) ||
                selectedDocuments.includes(doc.documentType)
            ).filter(doc => doc.status === 'APPROVED'); // Only approved documents
        } else {
            // Use all approved documents if none specified
            documentsToMerge = allDocuments.filter(doc => doc.status === 'APPROVED');
        }

        if (documentsToMerge.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No approved documents selected for PDF generation'
            });
        }

        const result = await PDFGenerator.generateCombinedPDF(application, documentsToMerge);

        // Update application record with the generated URL (Cloudinary or local)
        application.combinedPdfUrl = result.url || `/api/files/download/${result.fileName}`;
        application.progress.applicationPdfGenerated = true;
        await application.save();

        // If Cloudinary URL, return metadata for frontend to download directly
        if (result.cloudinaryUrl) {
            return res.status(200).json({
                success: true,
                message: 'Combined PDF generated successfully',
                data: {
                    fileName: result.fileName,
                    filePath: result.filePath,
                    url: result.cloudinaryUrl,
                    pdfUrl: result.cloudinaryUrl,
                    size: result.size,
                    storageType: 'cloudinary'
                }
            });
        }

        // For local files, verify existence and send directly
        const fs = require('fs');
        if (!fs.existsSync(result.filePath)) {
            console.error(`❌ Generated file not found at: ${result.filePath}`);
            return res.status(500).json({
                success: false,
                message: 'PDF was generated but file not found. Please try again.'
            });
        }

        // Return file directly instead of just URL
        const fileName = result.fileName.replace(/['"]/g, '');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Content-Length', result.size);
        res.setHeader('Cache-Control', 'no-cache');

        // Send file directly (need absolute path)
        const path = require('path');
        const absoluteFilePath = path.resolve(result.filePath);
        return res.sendFile(absoluteFilePath, (err) => {
            if (err) {
                console.error('Error sending PDF file:', err);
                if (!res.headersSent) {
                    return res.status(500).json({
                        success: false,
                        message: 'Failed to send PDF file',
                        error: process.env.NODE_ENV === 'development' ? err.message : 'Internal server error'
                    });
                }
            }
        });
    } catch (error) {
        console.error('Generate combined PDF error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to generate combined PDF',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

const generateDocumentsZIP = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { selectedDocuments } = req.body || {};

        const application = await StudentApplication.findOne({ applicationId });
        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        // Get selected documents - if not provided, use all approved documents
        let documentsToZip = [];
        const allDocuments = Array.isArray(application.documents)
            ? application.documents
            : Object.values(application.documents || {});

        if (selectedDocuments && selectedDocuments.length > 0) {
            // Filter documents based on selected IDs
            documentsToZip = allDocuments.filter(doc =>
                selectedDocuments.includes(doc._id?.toString()) ||
                selectedDocuments.includes(doc.documentType)
            ).filter(doc => doc.status === 'APPROVED'); // Only approved documents
        } else {
            // Use all approved documents if none specified
            documentsToZip = allDocuments.filter(doc => doc.status === 'APPROVED');
        }

        if (documentsToZip.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No approved documents selected for ZIP generation'
            });
        }

        const result = await PDFGenerator.generateDocumentsZIP(application, documentsToZip);

        // Update application record with the generated URL (Cloudinary or local)
        application.documentsZipUrl = result.url || `/api/files/download/${result.fileName}`;
        await application.save();

        // If Cloudinary URL, return metadata for frontend to download directly
        if (result.cloudinaryUrl) {
            return res.status(200).json({
                success: true,
                message: 'Documents ZIP generated successfully',
                data: {
                    fileName: result.fileName,
                    filePath: result.filePath,
                    url: result.cloudinaryUrl,
                    zipUrl: result.cloudinaryUrl,
                    size: result.size,
                    storageType: 'cloudinary'
                }
            });
        }

        // For local files, verify existence and send directly
        const fs = require('fs');
        if (!fs.existsSync(result.filePath)) {
            console.error(`❌ Generated ZIP file not found at: ${result.filePath}`);
            return res.status(500).json({
                success: false,
                message: 'ZIP was generated but file not found. Please try again.'
            });
        }

        // Return file directly instead of just URL
        const fileName = result.fileName.replace(/['"]/g, '');
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Content-Length', result.size);
        res.setHeader('Cache-Control', 'no-cache');

        // Send file directly (need absolute path)
        const path = require('path');
        const absoluteFilePath = path.resolve(result.filePath);
        return res.sendFile(absoluteFilePath, (err) => {
            if (err) {
                console.error('Error sending ZIP file:', err);
                if (!res.headersSent) {
                    return res.status(500).json({
                        success: false,
                        message: 'Failed to send ZIP file',
                        error: process.env.NODE_ENV === 'development' ? err.message : 'Internal server error'
                    });
                }
            }
        });
    } catch (error) {
        console.error('Generate documents ZIP error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to generate documents ZIP',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

const getApplicationReview = async (req, res) => {
    try {
        const { applicationId } = req.params;

        const application = await StudentApplication.findOne({ applicationId })
            .populate('user', 'fullName email phoneNumber')
            .populate('assignedAgent', 'fullName email phoneNumber')
            .populate('assignedStaff', 'fullName email phoneNumber');

        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        return res.status(200).json({
            success: true,
            data: application
        });
    } catch (error) {
        console.error('Get application review error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to get application review data',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// Helper function to send document review notifications
const sendDocumentReviewNotification = async (application, counts, feedbackSummary) => {
    try {
        const Notification = require('../models/Notification');

        let message = `Document review completed for application ${application.applicationId}. `;
        if (counts.approved > 0 && counts.rejected > 0) {
            message += `${counts.approved} documents approved, ${counts.rejected} documents rejected.`;
        } else if (counts.approved > 0) {
            message += `All ${counts.approved} documents approved.`;
        } else if (counts.rejected > 0) {
            message += `${counts.rejected} documents rejected.`;
        }

        if (feedbackSummary) {
            message += ` ${feedbackSummary}`;
        }

        // Create notification for the student
        if (application.user) {
            const studentNotification = new Notification({
                title: 'Document Review Update',
                content: message,
                shortDescription: 'Document Review Update',
                type: 'document_review',
                category: 'application',
                targetAudience: 'student',
                targetUsers: [application.user._id],
                priority: counts.rejected > 0 ? 'high' : 'medium',
                publishDate: new Date(),
                status: 'published',
                createdBy: application.reviewStatus.reviewedBy,
                lastModified: new Date(),
                modifiedBy: application.reviewStatus.reviewedBy
            });
            await studentNotification.save();
        }

        // Create notification for the agent (if different from student)
        if (application.assignedAgent && application.assignedAgent._id.toString() !== application.user._id.toString()) {
            const agentNotification = new Notification({
                title: 'Student Document Review Update',
                content: `Document review completed for student ${application.user?.fullName}'s application ${application.applicationId}. ${message}`,
                shortDescription: 'Student Document Review Update',
                type: 'document_review',
                category: 'application',
                targetAudience: 'agent',
                targetUsers: [application.assignedAgent._id],
                priority: counts.rejected > 0 ? 'high' : 'medium',
                publishDate: new Date(),
                status: 'published',
                createdBy: application.reviewStatus.reviewedBy,
                lastModified: new Date(),
                modifiedBy: application.reviewStatus.reviewedBy
            });
            await agentNotification.save();
        }

        console.log(`Document review notifications sent for application ${application.applicationId}`);
    } catch (error) {
        console.error('Error sending document review notifications:', error);
        // Don't throw error - notifications are not critical for the main flow
    }
};

// Helper function to send application status notifications
const sendApplicationStatusNotification = async (application, status, message) => {
    try {
        const Notification = require('../models/Notification');

        // Create notification for the student
        if (application.user) {
            const studentNotification = new Notification({
                title: `Application ${status}`,
                content: `Your application ${application.applicationId} has been ${status.toLowerCase()}. ${message}`,
                shortDescription: `Application ${status}`,
                type: 'application_status',
                category: 'application',
                targetAudience: 'student',
                targetUsers: [application.user._id],
                priority: status === 'APPROVED' ? 'high' : 'medium',
                publishDate: new Date(),
                status: 'published',
                createdBy: application.reviewStatus.reviewedBy,
                lastModified: new Date(),
                modifiedBy: application.reviewStatus.reviewedBy
            });
            await studentNotification.save();
        }

        // Create notification for the agent (if different from student)
        if (application.assignedAgent && application.assignedAgent._id.toString() !== application.user._id.toString()) {
            const agentNotification = new Notification({
                title: `Student Application ${status}`,
                content: `Application ${application.applicationId} for student ${application.user?.fullName} has been ${status.toLowerCase()}. ${message}`,
                shortDescription: `Student Application ${status}`,
                type: 'application_status',
                category: 'application',
                targetAudience: 'agent',
                targetUsers: [application.assignedAgent._id],
                priority: status === 'APPROVED' ? 'high' : 'medium',
                publishDate: new Date(),
                status: 'published',
                createdBy: application.reviewStatus.reviewedBy,
                lastModified: new Date(),
                modifiedBy: application.reviewStatus.reviewedBy
            });
            await agentNotification.save();
        }

        // Create notification for the submitter (if different from student and agent)
        if (application.submittedBy &&
            application.submittedBy._id.toString() !== application.user._id.toString() &&
            (!application.assignedAgent || application.submittedBy._id.toString() !== application.assignedAgent._id.toString())) {

            const submitterNotification = new Notification({
                title: `Submitted Application ${status}`,
                content: `Application ${application.applicationId} that you submitted for ${application.user?.fullName} has been ${status.toLowerCase()}. ${message}`,
                shortDescription: `Submitted Application ${status}`,
                type: 'application_status',
                category: 'application',
                targetAudience: application.submitterRole,
                targetUsers: [application.submittedBy._id],
                priority: status === 'APPROVED' ? 'high' : 'medium',
                publishDate: new Date(),
                status: 'published',
                createdBy: application.reviewStatus.reviewedBy,
                lastModified: new Date(),
                modifiedBy: application.reviewStatus.reviewedBy
            });
            await submitterNotification.save();
        }

        console.log(`Notifications sent for application ${application.applicationId} - Status: ${status}`);
    } catch (error) {
        console.error('Error sending application status notifications:', error);
        // Don't throw error - notifications are not critical for the main flow
    }
};

// Get document requirements
const getDocumentRequirements = async (req, res) => {
    try {
        res.status(200).json({
            success: true,
            data: {
                requirements: documentRequirements,
                uploadOrder: documentRequirements.uploadOrder,
                helpText: documentRequirements.helpText
            }
        });
    } catch (error) {
        console.error('Get document requirements error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get document requirements',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// Get document upload status for an application
const getDocumentUploadStatus = async (req, res) => {
    try {
        const { applicationId } = req.params;

        const application = await StudentApplication.findOne({ applicationId });
        if (!application) {
            return res.status(404).json({
                success: false,
                message: 'Application not found'
            });
        }

        const status = calculateDocumentUploadStatus(application.documents);

        res.status(200).json({
            success: true,
            data: status
        });
    } catch (error) {
        console.error('Get document upload status error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get document upload status',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// Upload a receipt for a specific installment
const uploadInstallmentReceipt = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { installmentNumber, receiptUrl } = req.body;

        const application = await StudentApplication.findOne({
            _id: applicationId,
            $or: [{ user: req.user._id }, { submittedBy: req.user._id }]
        });

        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        if (!application.financialStatus || !application.financialStatus.installments) {
            return res.status(400).json({ success: false, message: 'No installments found for this application' });
        }

        const installmentIndex = application.financialStatus.installments.findIndex(
            inst => inst.installmentNumber === Number(installmentNumber)
        );

        if (installmentIndex === -1) {
            return res.status(404).json({ success: false, message: 'Installment not found' });
        }

        if (application.financialStatus.installments[installmentIndex].status === 'VERIFIED') {
            return res.status(400).json({ success: false, message: 'Cannot upload receipt for a verified installment' });
        }

        application.financialStatus.installments[installmentIndex].receiptUrl = receiptUrl;
        application.financialStatus.installments[installmentIndex].status = 'PENDING';

        application.markModified('financialStatus');
        await application.save();

        res.status(200).json({
            success: true,
            data: application.financialStatus,
            message: 'Receipt uploaded successfully'
        });

    } catch (error) {
        console.error('Upload installment receipt error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to upload installment receipt',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// Advance workflow to the next step strictly
const advanceWorkflowStep = async (req, res) => {
    try {
        const { applicationId } = req.params;
        const { action, remarks } = req.body;

        const application = await StudentApplication.findOne({ applicationId });
        if (!application) {
            return res.status(404).json({ success: false, message: 'Application not found' });
        }

        const validTransitions = {
            'SUBMIT': { from: ['DRAFT'], to: 'SUBMITTED' },
            'START_REVIEW': { from: ['SUBMITTED'], to: 'UNDER_REVIEW' },
            'APPROVE': { from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'APPROVED' },
            'REJECT': { from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'REJECTED' },
            'REQUEST_COMPLETION': { from: ['APPROVED'], to: 'COMPLETION_REQUESTED' },
            'MARK_COMPLETED': { from: ['APPROVED', 'COMPLETION_REQUESTED'], to: 'COMPLETE' }
        };

        const transition = validTransitions[action];
        if (!transition) {
            return res.status(400).json({ success: false, message: 'Invalid action' });
        }

        const allowedFrom = Array.isArray(transition.from) ? transition.from : [transition.from];
        if (!allowedFrom.includes(application.status)) {
            return res.status(400).json({ 
                success: false, 
                message: `Cannot perform ${action}. Application is currently in ${application.status} status. Expected ${allowedFrom.join(' or ')}.` 
            });
        }

        // Super admin, or senior staff with the mark_complete power, can mark as complete
        if (action === 'MARK_COMPLETED' && !hasPower(req.user, 'mark_complete')) {
            return res.status(403).json({ success: false, message: 'You do not have permission to mark an application as completed' });
        }

        application.status = transition.to;
        application.workflowHistory.push({
            stage: transition.to,
            status: transition.to,
            updatedBy: req.user._id,
            action: action,
            remarks: remarks || `Status changed to ${transition.to}`,
            timestamp: new Date()
        });

        await application.save();

        res.status(200).json({
            success: true,
            data: application,
            message: `Application status updated to ${transition.to}`
        });

    } catch (error) {
        console.error('Advance workflow step error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to advance workflow step',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// PDF upload/storage functions removed - PDFs are generated client-side only

module.exports = {
    validateDocumentRequirements,
    calculateTotalFees,
    createApplication,
    updateApplication,
    saveDraft,
    submitApplication,
    getApplication,
    getUserApplications,
    getSubmittedApplications,
    updateApplicationStage,
    generateApplicationPDF,
    downloadApplicationPDF,
    getApplicationsByStatus,
    approveApplication,
    rejectApplication,
    getWorkflowStats,
    getDocumentReviewStats,
    verifyDocuments,
    fixDocumentReviewStatus,
    generateCombinedPDF,
    generateDocumentsZIP,
    getApplicationReview,
    getDocumentRequirements,
    getDocumentUploadStatus,
    uploadInstallmentReceipt,
    advanceWorkflowStep,
    // PDF upload/storage functions removed - PDFs are generated client-side only
};
