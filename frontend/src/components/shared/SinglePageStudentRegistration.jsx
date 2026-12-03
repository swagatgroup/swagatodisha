import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import api from "../../utils/api";
import SimpleDocumentUpload from "../forms/SimpleDocumentUpload";
import ApplicationPDFGenerator from "../forms/ApplicationPDFGenerator";
import CourseCategoryDetails from "./CourseCategoryDetails";
import TermsAndConditions from "../legal/TermsAndConditions";
import { showSuccessToast, showErrorToast, showLoading, closeLoading } from "../../utils/sweetAlert";
import { formatDateForInput } from "../../utils/dateUtils";
import { canEditApplication } from "../../utils/applicationStatuses";
import { hasPower } from "../../utils/seniorPowers";
import Swal from 'sweetalert2';
import AcademicQualificationsSection from "./AcademicQualificationsSection";
import UndertakingSection, { undertakingRules, validateUndertaking } from "./UndertakingSection";
import { requiredQualifications, resolveAdmissionLevel, validateQualification, serializeQualifications, QUALIFICATION_LABELS } from "../../utils/qualifications";

const BLANK_FORM = {
    personalDetails: {
        fullName: '', fathersName: '', mothersName: '', dateOfBirth: '', aadharNumber: '', otrNumber: '', apaarId: '', gender: '', category: '',
        nationality: 'Indian', maritalStatus: '', hasDisability: false, disabilityType: '', disabilityPercentage: '', isExServiceman: false, exServicemanRelation: '',
    },
    contactDetails: {
        email: '', primaryPhone: '', whatsappNumber: '',
        presentSameAsPermanent: false,
        currentAddress: { street: '', city: '', district: '', state: '', pincode: '', country: 'India' },
        permanentAddress: { street: '', city: '', district: '', state: '', pincode: '', country: 'India' },
    },
    courseDetails: { selectedCollege: '', selectedCourse: '', stream: '', campus: '', board: '' },
    guardianDetails: { guardianName: '', relationship: '', guardianPhone: '', guardianEmail: '' },
    academicQualifications: [],
    undertaking: {},
    documents: [],
    termsAccepted: false,
    referralCode: '',
    password: '',
};

const SinglePageStudentRegistration = ({
    onStudentUpdate,
    userRole = "student",
    showTitle = true,
    referralMode = false,
    prefilledReferralCode = "",
}) => {
    const { user, token } = useAuth();
    const navigate = useNavigate();
    const [pdfGenerated, setPdfGenerated] = useState(false);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [showPDFGenerator, setShowPDFGenerator] = useState(false);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const submitInFlightRef = useRef(false);
    const [application, setApplication] = useState(null);
    const [errors, setErrors] = useState({});
    const [colleges, setColleges] = useState([]);
    const [loadingColleges, setLoadingColleges] = useState(false);
    // Locks the 3 registration-sourced fields (fullName, email, phone) until user clicks Edit
    const [registrationDataLocked, setRegistrationDataLocked] = useState(false);
    const [isEditingAccountData, setIsEditingAccountData] = useState(false);
    const [allowRegistration, setAllowRegistration] = useState(true);
    const [checkingSettings, setCheckingSettings] = useState(true);
    // True once the saved application (if any) has loaded, so the photo pop-up knows if a photo exists
    const [formReady, setFormReady] = useState(false);

    useEffect(() => {
        const fetchSettings = async () => {
            try {
                const response = await api.get('/api/public-settings');
                if (response.data?.success && response.data?.data) {
                    setAllowRegistration(response.data.data.allowRegistration !== false);
                }
            } catch (error) {
                console.error('Error fetching public settings:', error);
            } finally {
                setCheckingSettings(false);
            }
        };
        fetchSettings();
    }, []);

    // Convert DD/MM/YYYY to ISO format (YYYY-MM-DD)
    const convertDDMMYYYYToISO = (dateString) => {
        if (!dateString) return '';
        // Check if already in ISO format
        if (dateString.match(/^\d{4}-\d{2}-\d{2}$/)) {
            return dateString;
        }
        // Parse DD/MM/YYYY format
        const parts = dateString.split('/');
        if (parts.length !== 3) return '';
        const day = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10);
        const year = parseInt(parts[2], 10);
        if (isNaN(day) || isNaN(month) || isNaN(year)) return '';
        // Validate date
        if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900 || year > 2100) return '';
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    };

    // Convert ISO format (YYYY-MM-DD) to DD/MM/YYYY
    const convertISOToDDMMYYYY = (dateString) => {
        if (!dateString) return '';
        // Check if already in DD/MM/YYYY format
        if (dateString.match(/^\d{2}\/\d{2}\/\d{4}$/)) {
            return dateString;
        }
        try {
            // Handle ISO format or other date formats
            const date = new Date(dateString);
            if (isNaN(date.getTime())) return '';
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            return `${day}/${month}/${year}`;
        } catch (error) {
            return '';
        }
    };

    // Validate DD/MM/YYYY format
    const validateDDMMYYYY = (dateString) => {
        if (!dateString) return false;
        const parts = dateString.split('/');
        if (parts.length !== 3) return false;
        const day = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10);
        const year = parseInt(parts[2], 10);
        if (isNaN(day) || isNaN(month) || isNaN(year)) return false;
        if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900 || year > 2100) return false;
        // Check if date is valid (e.g., not 32/01/2000)
        const date = new Date(year, month - 1, day);
        return date.getDate() === day && date.getMonth() === month - 1 && date.getFullYear() === year;
    };

    // Generate unique draft key for proper isolation
    const generateDraftKey = () => {
        const userId = user?._id || `anonymous_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        return `studentAppDraft_${userRole}_${userId}`;
    };
    const draftKey = generateDraftKey();

    // Function to clear application state and reset form
    const clearApplicationState = () => {
        setApplication(null);
        // Clear any cached application data
        try {
            localStorage.removeItem(`application_${user?._id || "local"}`);
        } catch (e) {
            console.warn("Could not clear cached application data");
        }
    };

    const [formData, setFormData] = useState(() => JSON.parse(JSON.stringify(BLANK_FORM)));
    // Boards, streams and subjects for previous qualifications (Website Management > Academic Subjects)
    const [catalog, setCatalog] = useState({ boards: [], streams: [] });
    useEffect(() => {
        api.get('/api/qualification-catalog', { silent: true })
            .then((res) => { if (res.data?.success) setCatalog(res.data.data); })
            .catch(() => { /* the form still works with typed-in boards and subjects */ });
    }, []);

    // Fetch colleges on mount
    const fetchColleges = async () => {
        try {
            setLoadingColleges(true);
            const response = await api.get('/api/colleges/public', { silent: true });
            if (response.data.success) {
                setColleges(response.data.data || []);
            }
        } catch (error) {
            console.error('Error fetching colleges:', error);
        } finally {
            setLoadingColleges(false);
        }
    };

    // Get courses for selected college
    const getCoursesForCollege = () => {
        if (!formData.courseDetails.selectedCollege) {
            return [];
        }
        const selectedCollegeData = colleges.find(
            (college) => college._id === formData.courseDetails.selectedCollege
        );
        return selectedCollegeData?.courses || [];
    };

    // Selected course record (category, sessions, semesters, duration come from here)
    const getSelectedCourseData = () =>
        getCoursesForCollege().find(c => c.courseName === formData.courseDetails.selectedCourse) || null;

    // Decides which previous qualifications are required: the stream (10th / 12th), the level the admin set, or the course name
    const admissionLevel = resolveAdmissionLevel(getSelectedCourseData(), formData.courseDetails.stream);
    // Marksheets named in the admission-type hint, e.g. ", Class 10 Marksheet" (none for Class 1 to 9)
    const qualificationDocsHint = requiredQualifications(admissionLevel)
        .map((level) => `, ${level === 'BELOW_10' ? 'Previous Class' : QUALIFICATION_LABELS[level]} Marksheet`).join('');
    const undertakingRule = undertakingRules({ userRole, referralMode });

    // Present address saved as a copy of the permanent one when "same" is ticked
    const contactForSave = (contact = formData.contactDetails) => ({
        ...contact,
        currentAddress: contact.presentSameAsPermanent ? { ...contact.permanentAddress } : contact.currentAddress,
    });
    // New parts of the application that every save sends
    const extrasForSave = () => ({
        academicQualifications: serializeQualifications(formData.academicQualifications || []),
        undertaking: formData.undertaking || {},
    });

    const setPersonal = (patch) => setFormData((prev) => ({ ...prev, personalDetails: { ...prev.personalDetails, ...patch } }));
    const setPresent = (patch) => setFormData((prev) => ({
        ...prev,
        contactDetails: { ...prev.contactDetails, currentAddress: { ...(prev.contactDetails.currentAddress || {}), ...patch } },
    }));

    // Photo / signature changes are saved to the draft straight away so they aren't lost
    const updateUndertaking = (patch) => {
        setFormData((prev) => {
            const undertaking = {
                ...(prev.undertaking || {}),
                ...patch,
                ...(userRole === 'agent' ? { agentName: user?.fullName || '' } : {}),
            };
            if (application?.applicationId && application.status === 'DRAFT') {
                api.put(`/api/student-application/${application.applicationId}/save-draft`, { data: { undertaking } })
                    .catch((err) => console.warn('Could not save undertaking to draft:', err?.response?.data || err?.message));
            }
            return { ...prev, undertaking };
        });
    };

    // BOARD course with several sessions: the student picks one; with one session it is used automatically
    const getSessionOptions = () => {
        const course = getSelectedCourseData();
        return course?.category === 'BOARD' ? (course.sessions || []) : [];
    };

    // Get streams for selected course
    const getStreamsForCourse = () => {
        if (!formData.courseDetails.selectedCourse) {
            return [];
        }
        const availableCourses = getCoursesForCollege();
        const selectedCourse = availableCourses.find(
            (course) => course.courseName === formData.courseDetails.selectedCourse
        );
        return (selectedCourse?.streams || []).map(s => typeof s === 'object' ? s.name : s).filter(Boolean);
    };

    // Get fee for selected course
    const getSelectedCourseFee = () => {
        if (!formData.courseDetails.selectedCourse) {
            return null;
        }
        const courses = getCoursesForCollege();
        const selected = courses.find(c => c.courseName === formData.courseDetails.selectedCourse);
        
        if (!selected) return null;

        if (formData.courseDetails.stream && selected.streams) {
            const streamData = selected.streams.find(s => 
                (typeof s === 'string' ? s : s.name) === formData.courseDetails.stream
            );
            if (streamData && typeof streamData === 'object' && streamData.price !== undefined) {
                return streamData.price;
            }
        }
        
        return selected.price ?? null;
    };

    // Check if selected course or stream is strictly paid
    const isCoursePaidOnly = () => {
        if (!formData.courseDetails.selectedCourse) {
            return false;
        }
        const courses = getCoursesForCollege();
        const selected = courses.find(c => c.courseName === formData.courseDetails.selectedCourse);
        
        if (!selected) return false;

        if (formData.courseDetails.stream && selected.streams) {
            const streamData = selected.streams.find(s => 
                (typeof s === 'string' ? s : s.name) === formData.courseDetails.stream
            );
            if (streamData && typeof streamData === 'object' && streamData.isPaidOnly !== undefined) {
                return streamData.isPaidOnly;
            }
        }
        
        return selected.isPaidOnly || false;
    };

    // Free admission: SC/ST, or General/OBC through PM Kisan / CM Kisan, and only when the course isn't paid-only
    const isFreeAdmissionAllowed = () => {
        const cat = formData.personalDetails.category;
        return ['SC', 'ST', 'General', 'OBC'].includes(cat) && !isCoursePaidOnly();
    };

    // Category or course changed and Free no longer applies -> back to Paid (both Free/Paid pickers read this field)
    useEffect(() => {
        if (formData.courseDetails.admissionType === 'free' && !isFreeAdmissionAllowed()) {
            setFormData(prev => ({ ...prev, courseDetails: { ...prev.courseDetails, admissionType: 'paid' } }));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [formData.personalDetails.category, formData.courseDetails.selectedCourse, formData.courseDetails.stream, formData.courseDetails.admissionType]);

    // Get campuses for selected college
    const getCampusesForCollege = () => {
        if (!formData.courseDetails.selectedCollege) {
            return [];
        }
        const selectedCollegeData = colleges.find(
            (college) => college._id === formData.courseDetails.selectedCollege
        );
        return selectedCollegeData?.campuses || [];
    };

    const handleEditAccountData = () => {
        Swal.fire({
            title: 'Edit Account Details?',
            text: 'Warning: Changing your Full Name, Email, or Phone Number here will permanently update your primary account information. Are you sure you want to proceed?',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#d33',
            cancelButtonColor: '#3085d6',
            confirmButtonText: 'Yes, I understand'
        }).then((result) => {
            if (result.isConfirmed) {
                setRegistrationDataLocked(false);
                setIsEditingAccountData(true);
            }
        });
    };

    const handleUpdateAccountData = async () => {
        try {
            showLoading('Updating your account data...');
            await api.put('/api/auth/profile', {
                fullName: formData.personalDetails.fullName,
                phoneNumber: formData.contactDetails.primaryPhone,
                email: formData.contactDetails.email
            });
            
            setRegistrationDataLocked(true);
            setIsEditingAccountData(false);
            closeLoading();
            showSuccessToast('Account information updated successfully!');
            if (typeof onStudentUpdate === 'function') {
                onStudentUpdate();
            }
        } catch (error) {
            closeLoading();
            showErrorToast(error.response?.data?.message || 'Failed to update account information');
        }
    };

    // Pre-fill from user account data (locked fields from signup)
    useEffect(() => {
        if (!user || user.role !== 'student') return;
        const userFullName = (user.fullName || '').toUpperCase();
        const userEmail = user.email || '';
        const userPhone = user.phoneNumber || '';
        
        setFormData(prev => ({
            ...prev,
            personalDetails: {
                ...prev.personalDetails,
                // Always use account name — it's the authoritative source
                fullName: userFullName || prev.personalDetails.fullName,
            },
            contactDetails: {
                ...prev.contactDetails,
                // Always use account email and phone — they are authoritative
                email: userEmail || prev.contactDetails.email,
                primaryPhone: userPhone || prev.contactDetails.primaryPhone,
            }
        }));

        if (userRole === 'student' && (userFullName || userEmail || userPhone)) {
            setRegistrationDataLocked(true);
        }
    }, [user, userRole]);

    useEffect(() => {
        fetchColleges();

        // Refresh colleges every 30 seconds to get latest updates
        const interval = setInterval(() => {
            fetchColleges();
        }, 30000);

        const loadExistingApplication = async () => {
            // In referral mode, skip loading own application — start fresh for someone else
            if (referralMode) {
                if (prefilledReferralCode) {
                    setFormData(prev => ({ ...prev, referralCode: prefilledReferralCode }));
                }
                return;
            }

            if (user && token) {
                // Always seed from user account first (these are the "locked" values)
                const userFullName = (user.fullName || '').toUpperCase();
                const userEmail = user.email || '';
                const userPhone = user.phoneNumber || '';

                try {
                    const response = await api.get("/api/student-application/my-application");
                    if (response.data.success && response.data.data) {
                        setApplication(response.data.data);
                        const existingData = response.data.data;
                        
                        // Merge personal details, but always use user account name if app name is empty
                        const existingPersonalDetails = {
                            ...BLANK_FORM.personalDetails,
                            ...(existingData.personalDetails || {}),
                            nationality: existingData.personalDetails?.nationality || 'Indian',
                            maritalStatus: existingData.personalDetails?.maritalStatus || '',
                            disabilityPercentage: existingData.personalDetails?.disabilityPercentage ?? '',
                            // Always prioritize user account name
                            fullName: userFullName || (existingData.personalDetails?.fullName || '').toUpperCase(),
                            dateOfBirth: existingData.personalDetails?.dateOfBirth ? convertISOToDDMMYYYY(existingData.personalDetails.dateOfBirth) : "",
                        };
                        
                        setFormData({
                            personalDetails: existingPersonalDetails,
                            contactDetails: {
                                ...BLANK_FORM.contactDetails,
                                ...(existingData.contactDetails || {}),
                                // Always prioritize user account email and phone
                                email: userEmail || existingData.contactDetails?.email || '',
                                primaryPhone: userPhone || existingData.contactDetails?.primaryPhone || '',
                                currentAddress: {
                                    ...BLANK_FORM.contactDetails.currentAddress,
                                    ...(existingData.contactDetails?.currentAddress || {})
                                },
                                presentSameAsPermanent: !!existingData.contactDetails?.presentSameAsPermanent,
                                permanentAddress: {
                                    ...BLANK_FORM.contactDetails.permanentAddress,
                                    ...(existingData.contactDetails?.permanentAddress || {}),
                                    district: existingData.contactDetails?.permanentAddress?.district || "",
                                },
                            },
                            courseDetails: {
                                ...BLANK_FORM.courseDetails,
                                ...(existingData.courseDetails || {})
                            },
                            guardianDetails: {
                                ...BLANK_FORM.guardianDetails,
                                ...(existingData.guardianDetails || {})
                            },
                            academicQualifications: (existingData.academicQualifications || []).map(q => ({
                                ...q,
                                yearOfPassing: q.yearOfPassing ? String(q.yearOfPassing) : '',
                                subjects: (q.subjects || []).map(sub => ({ ...sub, fullMarks: sub.fullMarks ?? '', marksObtained: sub.marksObtained ?? '' })),
                            })),
                            undertaking: existingData.undertaking || {},
                            documents: existingData.documents || [],
                            termsAccepted: existingData.termsAccepted || false,
                            referralCode: existingData.referralInfo?.referralCode || localStorage.getItem('pendingReferralCode') || "",
                        });
                        // Always lock registration fields for students (name/email/phone come from account)
                        if (userRole === 'student') {
                            setRegistrationDataLocked(true);
                        }
                    }
                } catch (error) {
                    // No existing application — pre-fill from user account and lock those fields
                    console.log("No existing application found, pre-filling from user account");
                    const pendingCode = localStorage.getItem('pendingReferralCode');
                    setFormData(prev => ({
                        ...prev,
                        personalDetails: {
                            ...prev.personalDetails,
                            fullName: userFullName,
                        },
                        contactDetails: {
                            ...prev.contactDetails,
                            email: userEmail,
                            primaryPhone: userPhone,
                        },
                        referralCode: pendingCode || prev.referralCode || '',
                    }));
                    // Lock these fields for students since they come from account
                    if (userRole === 'student' && (userFullName || userEmail || userPhone)) {
                        setRegistrationDataLocked(true);
                    }
                }
            }
        };

        loadExistingApplication().finally(() => setFormReady(true));

        return () => {
            clearInterval(interval);
        };
    }, [user, token, referralMode, prefilledReferralCode]);

    // Helper function to normalize guardian relationship to valid enum value
    const normalizeGuardianRelationship = (relationship) => {
        const validRelationships = ['Father', 'Mother', 'Brother', 'Sister', 'Uncle', 'Aunt', 'Grandfather', 'Grandmother', 'Other'];
        if (!relationship || !validRelationships.includes(relationship)) {
            console.warn(`Invalid guardian relationship "${relationship}", defaulting to "Other"`);
            return 'Other';
        }
        return relationship;
    };

    const validateForm = () => {
        const newErrors = {};

        // Personal Details validation
        if (!formData.personalDetails.fullName.trim()) {
            newErrors["personalDetails.fullName"] = "Full name is required";
        }
        if (!formData.personalDetails.dateOfBirth) {
            newErrors["personalDetails.dateOfBirth"] = "Date of birth is required";
        } else if (!validateDDMMYYYY(formData.personalDetails.dateOfBirth)) {
            newErrors["personalDetails.dateOfBirth"] = "Please enter a valid date in DD/MM/YYYY format";
        }
        if (!formData.personalDetails.gender) {
            newErrors["personalDetails.gender"] = "Gender is required";
        }
        if (!formData.personalDetails.aadharNumber || formData.personalDetails.aadharNumber.length !== 12) {
            newErrors["personalDetails.aadharNumber"] = "Valid 12-digit Aadhar number is required";
        }
        if (!formData.personalDetails.fathersName.trim()) {
            newErrors["personalDetails.fathersName"] = "Father's name is required";
        }
        if (!formData.personalDetails.mothersName.trim()) {
            newErrors["personalDetails.mothersName"] = "Mother's name is required";
        }
        if (!formData.personalDetails.category) {
            newErrors["personalDetails.category"] = "Category is required";
        }
        // Free admission for General/OBC needs a PM Kisan or CM Kisan number
        if (formData.courseDetails.admissionType === 'free' && ['General', 'OBC'].includes(formData.personalDetails.category)
            && !formData.personalDetails.pmKisanNumber && !formData.personalDetails.cmKisanNumber) {
            newErrors["personalDetails.kisanNumber"] = "Enter either PM Kisan Number or CM Kisan Number";
        }
        // OTR number is mandatory for free admission; APAAR ID is optional
        if (formData.courseDetails.admissionType === 'free' && !formData.personalDetails.otrNumber) {
            newErrors["personalDetails.otrNumber"] = "OTR Number is required for free admission";
        }
        if (formData.personalDetails.apaarId && formData.personalDetails.apaarId.length !== 12) {
            newErrors["personalDetails.apaarId"] = "APAAR ID must be 12 digits";
        }
        if (!String(formData.personalDetails.nationality || '').trim()) {
            newErrors["personalDetails.nationality"] = "Nationality is required";
        }
        if (!formData.personalDetails.maritalStatus) {
            newErrors["personalDetails.maritalStatus"] = "Marital status is required";
        }
        if (formData.personalDetails.hasDisability && !formData.personalDetails.disabilityType) {
            newErrors["personalDetails.disabilityType"] = "Choose the type of disability";
        }
        if (formData.personalDetails.isExServiceman && !formData.personalDetails.exServicemanRelation) {
            newErrors["personalDetails.exServicemanRelation"] = "Choose who is the ex-serviceman";
        }

        // Contact Details validation
        if (!formData.contactDetails.email.trim()) {
            newErrors["contactDetails.email"] = "Email is required";
        } else if (!/\S+@\S+\.\S+/.test(formData.contactDetails.email)) {
            newErrors["contactDetails.email"] = "Valid email is required";
        }
        if (!formData.contactDetails.primaryPhone || formData.contactDetails.primaryPhone.length !== 10) {
            newErrors["contactDetails.primaryPhone"] = "Valid 10-digit phone number is required";
        }
        if (!formData.contactDetails.permanentAddress.street.trim()) {
            newErrors["contactDetails.permanentAddress.street"] = "Street address is required";
        }
        if (!formData.contactDetails.permanentAddress.city.trim()) {
            newErrors["contactDetails.permanentAddress.city"] = "City is required";
        }
        if (!formData.contactDetails.permanentAddress.district?.trim()) {
            newErrors["contactDetails.permanentAddress.district"] = "District is required";
        }
        if (!formData.contactDetails.permanentAddress.state.trim()) {
            newErrors["contactDetails.permanentAddress.state"] = "State is required";
        }
        if (!formData.contactDetails.permanentAddress.pincode || formData.contactDetails.permanentAddress.pincode.length !== 6) {
            newErrors["contactDetails.permanentAddress.pincode"] = "Valid 6-digit pincode is required";
        }
        // Present address (unless same as permanent)
        if (!formData.contactDetails.presentSameAsPermanent) {
            const present = formData.contactDetails.currentAddress || {};
            ['street', 'city', 'district', 'state'].forEach((field) => {
                if (!String(present[field] || '').trim()) {
                    newErrors[`contactDetails.currentAddress.${field}`] = "Required (or tick 'Same as permanent address')";
                }
            });
            if (!present.pincode || present.pincode.length !== 6) {
                newErrors["contactDetails.currentAddress.pincode"] = "Valid 6-digit pincode is required";
            }
        }

        // Course Details validation
        if (!formData.courseDetails.selectedCollege) {
            newErrors["courseDetails.selectedCollege"] = "Institution selection is required";
        }
        if (!formData.courseDetails.selectedCourse.trim()) {
            newErrors["courseDetails.selectedCourse"] = "Course selection is required";
        }
        if (!formData.courseDetails.campus) {
            newErrors["courseDetails.campus"] = "Campus selection is required";
        }
        if (getSessionOptions().length > 1 && !getSessionOptions().includes(formData.courseDetails.session)) {
            newErrors["courseDetails.session"] = "Session selection is required";
        }
        if (!String(formData.courseDetails.board || '').trim()) {
            newErrors["courseDetails.board"] = "Board / university of this course is required";
        }

        // Guardian Details validation
        if (!formData.guardianDetails.guardianName.trim()) {
            newErrors["guardianDetails.guardianName"] = "Guardian name is required";
        }
        if (!formData.guardianDetails.relationship) {
            newErrors["guardianDetails.relationship"] = "Relationship is required";
        }
        if (!formData.guardianDetails.guardianPhone || formData.guardianDetails.guardianPhone.length !== 10) {
            newErrors["guardianDetails.guardianPhone"] = "Valid 10-digit guardian phone is required";
        }

        // Previous qualifications: every level the course needs, each one complete
        const qualifications = formData.academicQualifications || [];
        const missingLevels = requiredQualifications(admissionLevel).filter(level => !qualifications.some(q => q.level === level));
        if (missingLevels.length) {
            newErrors["academic.required"] = `Add: ${missingLevels.map(l => QUALIFICATION_LABELS[l]).join(', ')}`;
        }
        qualifications.forEach((q, i) => {
            Object.entries(validateQualification(q)).forEach(([field, message]) => {
                newErrors[`academic.${i}.${field}`] = message;
            });
        });

        // Photo & undertaking
        Object.assign(newErrors, validateUndertaking(formData.undertaking, undertakingRule));

        // Terms validation
        if (!formData.termsAccepted) {
            newErrors["termsAccepted"] = "You must accept the terms and conditions";
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const hasMinimumForCreate = () => {
        return (
            formData.personalDetails.fullName &&
            formData.contactDetails.email &&
            formData.courseDetails.selectedCollege &&
            formData.courseDetails.selectedCourse
        );
    };

    const saveDraft = async () => {
        if (!hasMinimumForCreate()) {
            showErrorToast("Please fill in at least the basic required fields before saving");
            return;
        }

        try {
            setSaving(true);

            // If user is authenticated, try to save to server
            if (user && token) {
                try {
                    if (application && application.applicationId) {
                        // Update existing application
                        // Convert date format from DD/MM/YYYY to ISO (YYYY-MM-DD) before saving
                        const personalDetailsForSave = {
                            ...formData.personalDetails,
                            dateOfBirth: convertDDMMYYYYToISO(formData.personalDetails.dateOfBirth) || formData.personalDetails.dateOfBirth,
                            
                        };
                        await api.put(`/api/student-application/${application.applicationId}/save-draft`, {
                            data: {
                                personalDetails: personalDetailsForSave,
                                contactDetails: contactForSave(),
                                courseDetails: formData.courseDetails,
                                ...extrasForSave(),
                                guardianDetails: {
                                    ...formData.guardianDetails,
                                    relationship: normalizeGuardianRelationship(formData.guardianDetails?.relationship)
                                },
                                documents: formData.documents,
                            },
                            stage: "REGISTRATION",
                        });
                    } else {
                        // Create new application
                        // Convert date format from DD/MM/YYYY to ISO (YYYY-MM-DD) before submitting
                        const personalDetailsForSubmit = {
                            ...formData.personalDetails,
                            dateOfBirth: convertDDMMYYYYToISO(formData.personalDetails.dateOfBirth) || formData.personalDetails.dateOfBirth,
                            
                        };
                        const response = await api.post("/api/student-application/create", {
                            personalDetails: personalDetailsForSubmit,
                            contactDetails: contactForSave(),
                            courseDetails: formData.courseDetails,
                            ...extrasForSave(),
                            guardianDetails: {
                                ...formData.guardianDetails,
                                relationship: normalizeGuardianRelationship(formData.guardianDetails?.relationship)
                            },
                            financialDetails: {},
                            referralCode: formData.referralCode || undefined,
                        });
                        if (response.data.success) {
                            setApplication(response.data.data);
                            showSuccessToast("Draft created on server");
                        }
                    }
                } catch (createErr) {
                    console.error("Create draft failed:", createErr);
                    // Fallback to local save
                    try {
                        const key = generateDraftKey();
                        localStorage.setItem(key, JSON.stringify(formData));
                        showSuccessToast("Draft saved locally (server unavailable)");
                    } catch (_) { }
                }
            } else {
                // User not authenticated, save locally
                try {
                    const key = generateDraftKey();
                    localStorage.setItem(key, JSON.stringify(formData));
                    showSuccessToast("Draft saved locally");
                } catch (_) { }
            }
        } catch (error) {
            console.error("Error saving draft:", error);
            showErrorToast("Failed to save draft");
        } finally {
            setSaving(false);
        }
    };

    const handleGeneratePDF = async () => {
        setShowPDFGenerator(true);
    };

    const handlePDFGenerated = (pdfBlobUrl, backendPdfUrl = null, newApplication = null) => {
        console.log('📄 PDF Generated callback:', { pdfBlobUrl, newApplication });
        setPdfUrl(pdfBlobUrl);
        
        // If a new application was created, update the application state
        if (newApplication) {
            console.log('✅ Updating application state:', newApplication);
            setApplication(newApplication);
        }
        
        setPdfGenerated(true);
        setShowPDFGenerator(false);
        showSuccessToast("PDF generated successfully! You can now download or preview it.");
    };

    const downloadPDF = () => {
        if (pdfUrl) {
            const link = document.createElement('a');
            link.href = pdfUrl;
            link.download = `student-application-${formData.personalDetails.fullName || 'application'}.pdf`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    };

    const previewPDF = () => {
        if (pdfUrl) {
            window.open(pdfUrl, '_blank');
        }
    };

    const handleRegeneratePDF = () => {
        // Clear existing PDF data
        setPdfUrl(null);
        setPdfGenerated(false);

        // Show the PDF generator modal again
        setShowPDFGenerator(true);

        showSuccessToast("Regenerating PDF with latest form data...");
    };

    const debugDocuments = () => {
        console.log('=== DEBUG DOCUMENTS ===');
        console.log('Current documents:', formData.documents);
        console.log('Document count:', Object.keys(formData.documents || {}).length);
        console.log('Document keys:', Object.keys(formData.documents || {}));
        console.log('========================');
    };

    const fillMockData = () => {
        // Random name generators
        const firstNames = ["Raj", "Priya", "Amit", "Sneha", "Vikram", "Anjali", "Rohit", "Kavya", "Arjun", "Divya", "Siddharth", "Meera", "Karan", "Isha", "Aditya", "Riya", "Nikhil", "Pooja", "Rahul", "Shreya"];
        const lastNames = ["Kumar", "Sharma", "Patel", "Singh", "Reddy", "Verma", "Gupta", "Mehta", "Jain", "Shah", "Rao", "Nair", "Malhotra", "Chopra", "Agarwal", "Bansal", "Kapoor", "Tiwari", "Yadav", "Mishra"];
        
        const getRandomElement = (arr) => arr[Math.floor(Math.random() * arr.length)];
        const getRandomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
        const getRandomPhone = () => {
            const prefix = [6, 7, 8, 9][Math.floor(Math.random() * 4)];
            return `${prefix}${getRandomInt(100000000, 999999999)}`;
        };
        const getRandomAadhar = () => {
            return Array.from({ length: 12 }, () => getRandomInt(0, 9)).join('');
        };
        const getRandomPincode = () => {
            return getRandomInt(100000, 999999).toString();
        };
        
        // Random date between 1995 and 2010 in DD/MM/YYYY format
        const year = getRandomInt(1995, 2010);
        const month = String(getRandomInt(1, 12)).padStart(2, '0');
        const day = String(getRandomInt(1, 28)).padStart(2, '0');
        const dateOfBirth = '01/01/2000';
        
        // Random registration date (recent)
        const regYear = getRandomInt(2020, 2024);
        const regMonth = String(getRandomInt(1, 12)).padStart(2, '0');
        const regDay = String(getRandomInt(1, 28)).padStart(2, '0');
        const registrationDate = `${regYear}-${regMonth}-${regDay}`;
        
        const firstName = getRandomElement(firstNames);
        const lastName = getRandomElement(lastNames);
        const fullName = `${firstName} ${lastName}`;
        const fatherName = `${getRandomElement(firstNames)} ${lastName}`;
        const motherName = `${getRandomElement(firstNames)} ${lastName}`;
        const guardianName = `${getRandomElement(firstNames)} ${lastName}`;
        
        const email = `${firstName.toLowerCase()}.${lastName.toLowerCase()}${getRandomInt(1, 999)}@example.com`;
        const guardianEmail = `${guardianName.split(' ')[0].toLowerCase()}.${lastName.toLowerCase()}${getRandomInt(1, 999)}@example.com`;
        
        const primaryPhone = getRandomPhone();
        const whatsappNumber = getRandomPhone();
        const guardianPhone = getRandomPhone();
        
        const cities = ["Mumbai", "Delhi", "Bangalore", "Hyderabad", "Chennai", "Kolkata", "Pune", "Ahmedabad", "Jaipur", "Lucknow", "Bhubaneswar", "Cuttack", "Rourkela", "Berhampur", "Sambalpur"];
        const states = ["Maharashtra", "Delhi", "Karnataka", "Telangana", "Tamil Nadu", "West Bengal", "Maharashtra", "Gujarat", "Rajasthan", "Uttar Pradesh", "Odisha", "Odisha", "Odisha", "Odisha", "Odisha"];
        const streets = ["Main Road", "MG Road", "Park Street", "Church Street", "Market Street", "Station Road", "College Road", "Hospital Road", "Temple Street", "Gandhi Nagar"];
        
        const cityIndex = getRandomInt(0, cities.length - 1);
        const city = cities[cityIndex];
        const state = states[cityIndex];
        const street = `${getRandomInt(1, 999)} ${getRandomElement(streets)}`;
        
        let mockCollege = '';
        let mockCourse = '';
        if (colleges && colleges.length > 0) {
            const randomCollege = getRandomElement(colleges);
            mockCollege = randomCollege._id;
            if (randomCollege.courses && randomCollege.courses.length > 0) {
                const randomCourse = getRandomElement(randomCollege.courses);
                mockCourse = randomCourse.courseName;
            }
        }
        
        const categories = ["General", "OBC", "SC", "ST", "EWS"];
        const genders = ["Male", "Female", "Other"];
        const relationships = ["Father", "Mother", "Brother", "Sister", "Uncle", "Aunt", "Grandfather", "Grandmother", "Other"];
        const courses = ["Bachelor of Technology", "Bachelor of Science", "Bachelor of Arts", "Bachelor of Commerce", "Master of Technology", "Master of Science"];
        const streams = ["Computer Science", "Electronics", "Mechanical", "Civil", "Electrical", "Information Technology", "Data Science", "Artificial Intelligence"];
        
        const referralCode = Array.from({ length: 8 }, () => {
            const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
            return chars[Math.floor(Math.random() * chars.length)];
        }).join('');
        
        const mockData = {
            personalDetails: {
                fullName: (formData.personalDetails && formData.personalDetails.fullName) ? formData.personalDetails.fullName : fullName,
                dateOfBirth: dateOfBirth,
                
                gender: getRandomElement(genders),
                aadharNumber: getRandomAadhar(),
                otrNumber: getRandomAadhar(),
                category: getRandomElement(categories),
                fathersName: fatherName,
                mothersName: motherName,
                nationality: 'Indian',
                maritalStatus: 'Unmarried',
                hasDisability: false,
                disabilityType: '',
                disabilityPercentage: '',
                isExServiceman: false,
                exServicemanRelation: '',
            },
            contactDetails: {
                email: (formData.contactDetails && formData.contactDetails.email) ? formData.contactDetails.email : email,
                primaryPhone: (formData.contactDetails && formData.contactDetails.primaryPhone) ? formData.contactDetails.primaryPhone : primaryPhone,
                whatsappNumber: whatsappNumber,
                communicationMode: ["Email", "WhatsApp"],
                permanentAddress: {
                    street: street,
                    city: city,
                    district: 'Sundergarh',
                    state: state,
                    pincode: getRandomPincode(),
                    country: 'India'
                },
                presentSameAsPermanent: true,
                currentAddress: {
                    street: street,
                    city: city,
                    district: 'Sundergarh',
                    state: state,
                    pincode: getRandomPincode(),
                    country: 'India'
                },
            },
            academicQualifications: formData.academicQualifications || [],
            undertaking: formData.undertaking || {},
            courseDetails: {
                selectedCollege: mockCollege,
                selectedCourse: mockCourse,
                stream: '',
                campus: ''
            },
            guardianDetails: {
                guardianName: guardianName,
                relationship: getRandomElement(relationships),
                guardianPhone: guardianPhone,
                guardianEmail: guardianEmail,
            },
            referralCode: referralCode,
            documents: {
                passport_photo: { 
                    name: `passport-photo-${getRandomInt(1000, 9999)}.jpg`, 
                    size: getRandomInt(200000, 800000), 
                    downloadUrl: `http://example.com/passport-photo-${getRandomInt(1000, 9999)}.jpg` 
                },
                aadhar_card: { 
                    name: `aadhar-card-${getRandomInt(1000, 9999)}.pdf`, 
                    size: getRandomInt(500000, 2000000), 
                    downloadUrl: `http://example.com/aadhar-card-${getRandomInt(1000, 9999)}.pdf` 
                },
                caste_certificate: { 
                    name: `caste-certificate-${getRandomInt(1000, 9999)}.pdf`, 
                    size: getRandomInt(800000, 2500000), 
                    downloadUrl: `http://example.com/caste-certificate-${getRandomInt(1000, 9999)}.pdf` 
                },
                income_certificate: { 
                    name: `income-certificate-${getRandomInt(1000, 9999)}.pdf`, 
                    size: getRandomInt(1000000, 3000000), 
                    downloadUrl: `http://example.com/income-certificate-${getRandomInt(1000, 9999)}.pdf` 
                },
                marksheet_10th: { 
                    name: `10th-marksheet-${getRandomInt(1000, 9999)}.pdf`, 
                    size: getRandomInt(900000, 2500000), 
                    downloadUrl: `http://example.com/10th-marksheet-${getRandomInt(1000, 9999)}.pdf` 
                },
                resident_certificate: { 
                    name: `resident-certificate-${getRandomInt(1000, 9999)}.pdf`, 
                    size: getRandomInt(600000, 2000000), 
                    downloadUrl: `http://example.com/resident-certificate-${getRandomInt(1000, 9999)}.pdf` 
                },
            },
        };

        setFormData(mockData);
        showSuccessToast(`Random mock data filled for ${fullName}! You can now test PDF generation.`);
    };

    const handleSubmit = async () => {
        // Hard guard against double-click/double-trigger submissions
        if (submitInFlightRef.current) return;

        if (!validateForm()) {
            showErrorToast("Please fill in all required fields correctly");
            return;
        }

        // PDF generation is optional - no check needed for submission

        try {
            submitInFlightRef.current = true;
            setLoading(true);

            // PDF generation check - no upload needed

            // If an application already exists, save latest data then submit
            if (application && (application.applicationId || application._id)) {
                const appId = application.applicationId || application._id;
                console.log('Application ID:', appId);
                console.log('Application object:', application);

                if (!appId) {
                    console.error('Application ID is undefined, cannot proceed with update');
                    showErrorToast('Application ID is missing. Please try creating a new application.');
                    return;
                }

                try {
                    // First, try to verify the application exists in the database
                    const verifyRes = await api.get(`/api/student-application/my-application`);
                    if (!verifyRes.data.success || !verifyRes.data.data) {
                        console.log('Application not found in database, clearing local state and creating new one');
                        showErrorToast('Previous application not found. Creating a new application...');
                        clearApplicationState();
                        // Fall through to create new application
                    } else {
                        // Application exists, proceed with update
                        try {
                            // Convert documents object to array format expected by backend
                            const documentsArray = Object.entries(formData.documents || {}).map(([key, doc]) => ({
                                documentType: key,
                                fileName: doc.name || doc.fileName || 'unknown',
                                filePath: doc.downloadUrl || doc.filePath || '',
                                fileSize: doc.size || 0,
                                mimeType: doc.type || doc.mimeType || 'application/octet-stream',
                                status: 'PENDING' // Valid enum: PENDING, APPROVED, REJECTED
                            }));

                            await api.put(
                                `/api/student-application/${appId}/save-draft`,
                                {
                                    data: {
                                        personalDetails: {
                                            ...formData.personalDetails,
                                            dateOfBirth: convertDDMMYYYYToISO(formData.personalDetails.dateOfBirth) || formData.personalDetails.dateOfBirth,
                                        },
                                        contactDetails: contactForSave(),
                                        ...extrasForSave(),
                                        courseDetails: {
                                            selectedCollege: formData.courseDetails?.selectedCollege || '',
                                            selectedCourse: formData.courseDetails?.selectedCourse || '',
                                            stream: formData.courseDetails?.stream || '',
                                            campus: formData.courseDetails?.campus || '',
                                            session: formData.courseDetails?.session || '',
                                            board: formData.courseDetails?.board || '',
                                            admissionType: formData.courseDetails?.admissionType || 'paid',
                                            institutionName: colleges.find(c => c._id === formData.courseDetails?.selectedCollege)?.name || '',
                                            courseName: formData.courseDetails?.selectedCourse || ''
                                        },
                                        guardianDetails: {
                                            ...formData.guardianDetails,
                                            relationship: normalizeGuardianRelationship(formData.guardianDetails?.relationship)
                                        },
                                        documents: documentsArray,
                                    },
                                    stage: "APPLICATION_PDF",
                                }
                            );
                        } catch (e) {
                            // proceed to submit even if draft save fails; backend validates progress
                            console.warn(
                                "Draft save before submit failed:",
                                e?.response?.data || e?.message
                            );
                        }

                        const submitRes = await api.put(
                            `/api/student-application/${appId}/submit`,
                            {
                                termsAccepted: true,
                            }
                        );

                        if (submitRes.data.success) {
                            if (referralMode) {
                                showSuccessToast('Referral application submitted successfully!');
                                if (onStudentUpdate) onStudentUpdate(submitRes.data.data);
                                // Reset form but keep referral code for next referral
                                setFormData(prev => ({
                        ...BLANK_FORM,
                                    referralCode: prefilledReferralCode
                                }));
                                setApplication(null);
                            } else {
                                showSuccessToast('Application submitted successfully! Redirecting to dashboard...');
                                if (onStudentUpdate) onStudentUpdate(submitRes.data.data);
                                setTimeout(() => { navigate('/dashboard', { replace: true }); }, 1500);
                            }
                        }
                        return;
                    }
                } catch (verifyError) {
                    console.log('Error verifying application, clearing local state and creating new one');
                    clearApplicationState();
                    // Fall through to create new application
                }
            }

            // Always use workflow endpoints (create -> save-draft -> submit)
            // This prevents duplicate registrations caused by mixing endpoints.
            // Convert documents object to array format expected by backend
            const documentsArray = Object.entries(formData.documents || {}).map(([key, doc]) => ({
                documentType: key,
                fileName: doc.name || doc.fileName || 'unknown',
                filePath: doc.downloadUrl || doc.filePath || '',
                fileSize: doc.size || 0,
                mimeType: doc.type || doc.mimeType || 'application/octet-stream',
                status: 'PENDING'
            }));

            // Sanitize phone numbers (remove spaces, +, -, etc.)
            const sanitizePhone = (phone) => {
                if (!phone) return phone;
                return phone.toString().replace(/[\s\+\-\(\)]/g, '').trim();
            };

            // Convert date format from DD/MM/YYYY to ISO (YYYY-MM-DD) before submitting
            const personalDetailsForSubmit = {
                ...formData.personalDetails,
                dateOfBirth: convertDDMMYYYYToISO(formData.personalDetails.dateOfBirth) || formData.personalDetails.dateOfBirth,
                
            };

            // Ensure we have an applicationId (create draft if needed)
            let appId = application?.applicationId;
            if (!appId) {
                const createRes = await api.post("/api/student-application/create", {
                    personalDetails: personalDetailsForSubmit,
                    contactDetails: contactForSave(),
                    courseDetails: formData.courseDetails,
                    ...extrasForSave(),
                    guardianDetails: {
                        ...formData.guardianDetails,
                        relationship: normalizeGuardianRelationship(formData.guardianDetails?.relationship)
                    },
                    financialDetails: {},
                    referralCode: formData.referralCode || undefined,
                    password: formData.password || undefined,
                    isReferral: referralMode,
                });

                if (!createRes.data?.success || !createRes.data?.data?.applicationId) {
                    showErrorToast(createRes.data?.message || "Failed to create draft application");
                    return;
                }

                setApplication(createRes.data.data);
                appId = createRes.data.data.applicationId;
            }

            // Save latest data before submit
            let saveRes;
            try {
                saveRes = await api.put(`/api/student-application/${appId}/save-draft`, {
                    data: {
                        personalDetails: personalDetailsForSubmit,
                        contactDetails: {
                            ...contactForSave(),
                            primaryPhone: sanitizePhone(formData.contactDetails?.primaryPhone),
                            whatsappNumber: sanitizePhone(formData.contactDetails?.whatsappNumber)
                        },
                        ...extrasForSave(),
                        courseDetails: {
                            selectedCollege: formData.courseDetails?.selectedCollege || '',
                            selectedCourse: formData.courseDetails?.selectedCourse || '',
                            stream: formData.courseDetails?.stream || '',
                            campus: formData.courseDetails?.campus || '',
                            session: formData.courseDetails?.session || '',
                            board: formData.courseDetails?.board || '',
                            institutionName: colleges.find(c => c._id === formData.courseDetails?.selectedCollege)?.name || '',
                            courseName: formData.courseDetails?.selectedCourse || '',
                            admissionType: formData.courseDetails?.admissionType || 'paid'
                        },
                        guardianDetails: {
                            ...formData.guardianDetails,
                            guardianPhone: sanitizePhone(formData.guardianDetails?.guardianPhone),
                            relationship: normalizeGuardianRelationship(formData.guardianDetails?.relationship)
                        },
                        documents: documentsArray,
                    },
                    stage: "SUBMITTED",
                });
            } catch (draftErr) {
                if (draftErr.response?.status === 404) {
                    console.warn("save-draft endpoint not found on backend (older version), proceeding with submit only");
                    saveRes = { data: { success: true, data: null } };
                } else {
                    throw draftErr;
                }
            }

            let submitRes;
            try {
                submitRes = await api.put(`/api/student-application/${appId}/submit`, {
                    termsAccepted: true,
                });
            } catch (submitErr) {
                // Fallback for older backend versions that don't have the explicit submit route
                // The save-draft call above with stage: "SUBMITTED" already did the submission
                if (submitErr.response?.status === 404 || submitErr.response?.status === 400) {
                    console.warn("Submit endpoint fallback used:", submitErr.message);
                    submitRes = { data: { success: true, data: saveRes.data?.data } };
                } else {
                    throw submitErr;
                }
            }

            if (submitRes.data?.success || saveRes.data?.success) {
                localStorage.removeItem('pendingReferralCode');
                if (referralMode) {
                    showSuccessToast('Referral application submitted successfully!');
                    if (onStudentUpdate) onStudentUpdate(submitRes.data.data);
                    // Reset form but keep referral code pre-filled for next referral
                    setFormData(prev => ({
                        ...BLANK_FORM,
                        referralCode: prefilledReferralCode
                    }));
                    setApplication(null);
                } else {
                    showSuccessToast('Application submitted successfully! Redirecting to dashboard...');
                    if (onStudentUpdate) onStudentUpdate(submitRes.data.data);
                    setTimeout(() => navigate('/dashboard', { replace: true }), 1500);
                }
            } else {
                showErrorToast(submitRes.data?.message || 'Failed to submit application');
            }
        } catch (error) {
            console.error("Submit error:", error);
            console.error("Error response:", error?.response?.data);
            console.error("Error status:", error?.response?.status);
            const serverMessage =
                error?.response?.data?.message ||
                error?.message ||
                "Failed to submit application";
            showErrorToast(serverMessage);
        } finally {
            setLoading(false);
            submitInFlightRef.current = false;
        }
    };

    const renderPDFSection = () => {
        if (!pdfGenerated) {
            return (
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.6 }}
                    className="space-y-6"
                >
                    <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
                        <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                            <span className="bg-[#D0E9FB] dark:bg-[#122048] text-[#0E1A3D] dark:text-[#C084FC] rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold mr-3">9</span>
                            Generate PDF
                        </h3>
                        <p className="text-gray-600 dark:text-gray-300 mt-1">Generate your application PDF before submitting</p>
                    </div>

                    <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-6 text-center">
                        <div className="mb-4">
                            <div className="w-16 h-16 bg-[#D0E9FB] dark:bg-[#122048] rounded-full flex items-center justify-center mx-auto mb-4">
                                <svg className="w-8 h-8 text-[#0E1A3D] dark:text-[#C084FC]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                </svg>
                            </div>
                            <h4 className="text-lg font-medium text-gray-900 dark:text-white mb-2">Ready to Generate PDF?</h4>
                            <p className="text-gray-600 dark:text-gray-300">Click the button below to generate your application PDF document.</p>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-3 justify-center">
                            <button
                                type="button"
                                onClick={fillMockData}
                                className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 flex items-center"
                            >
                                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2m0 0V5a2 2 0 012-2h4a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2h4zM8 7h8M8 7v14M16 7v14" />
                                </svg>
                                Fill Mock Data
                            </button>
                            <button
                                type="button"
                                onClick={debugDocuments}
                                className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 flex items-center"
                            >
                                🐛 Debug Documents
                            </button>

                            <button
                                type="button"
                                onClick={handleGeneratePDF}
                                disabled={loading || !hasMinimumForCreate()}
                                className="px-6 py-3 bg-[#0E1A3D] text-white rounded-lg hover:bg-[#0A1430] disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                            >
                                {loading ? (
                                    <>
                                        <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                        </svg>
                                        Generating PDF...
                                    </>
                                ) : (
                                    <>
                                        <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                        </svg>
                                        Generate PDF
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </motion.div>
            );
        } else {
            return (
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.6 }}
                    className="space-y-6"
                >
                    <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
                        <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                            <span className="bg-green-100 dark:bg-green-900 text-green-600 dark:text-green-300 rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold mr-3">✓</span>
                            PDF Generated Successfully
                        </h3>
                        <p className="text-gray-600 dark:text-gray-300 mt-1">Your application PDF has been generated and is ready for submission</p>
                    </div>

                    <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4 mb-6">
                        <div className="flex items-center">
                            <svg className="w-5 h-5 text-green-600 dark:text-green-400 mr-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                            <p className="text-green-800 dark:text-green-200 font-medium">PDF generated successfully! You can now submit your application.</p>
                        </div>
                    </div>

                    <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-6">
                        <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center">
                                <div className="w-12 h-12 bg-[#D0E9FB] dark:bg-[#122048] rounded-full flex items-center justify-center mr-4">
                                    <svg className="w-6 h-6 text-[#0E1A3D] dark:text-[#C084FC]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                    </svg>
                                </div>
                                <div>
                                    <h4 className="text-lg font-medium text-gray-900 dark:text-white">Application PDF</h4>
                                    <p className="text-sm text-gray-600 dark:text-gray-300">Ready for download and submission</p>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={previewPDF}
                                className="flex-1 px-4 py-2 bg-[#004D98] text-white rounded-lg hover:bg-[#003B75] flex items-center justify-center"
                            >
                                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                </svg>
                                Preview
                            </button>
                            <button
                                type="button"
                                onClick={downloadPDF}
                                className="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center justify-center"
                            >
                                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                </svg>
                                Download
                            </button>
                            <button
                                type="button"
                                onClick={handleRegeneratePDF}
                                className="flex-1 px-4 py-2 bg-[#0E1A3D] text-white rounded-lg hover:bg-[#0A1430] flex items-center justify-center"
                            >
                                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                </svg>
                                Regenerate PDF
                            </button>
                            <button
                                type="button"
                                className="flex-1 px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 flex items-center justify-center"
                            >
                                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                                </svg>
                                Print
                            </button>
                        </div>
                    </div>
                </motion.div>
            );
        }
    };

    const renderForm = () => (
        <div className="space-y-8">
            {/* Personal Information Section */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
            >
                <div className="border-b border-gray-200 dark:border-gray-700 pb-4 flex items-center justify-between">
                    <div>
                        <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                            <span className="bg-[#D0E9FB] dark:bg-[#122048] text-[#0E1A3D] dark:text-[#C084FC] rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold mr-3">1</span>
                            Personal Information
                            {registrationDataLocked && (
                                <span className="ml-2 inline-flex items-center gap-1 text-xs font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 px-2 py-0.5 rounded-full">
                                    <i className="fa-solid fa-lock text-[10px]"></i> From Registration
                                </span>
                            )}
                        </h3>
                        <p className="text-gray-600 dark:text-gray-300 mt-1">Basic personal details</p>
                    </div>
                    {!registrationDataLocked && isEditingAccountData ? (
                        <button
                            type="button"
                            onClick={handleUpdateAccountData}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-green-600 border border-transparent rounded-lg hover:bg-green-700 transition-colors"
                        >
                            <i className="fa-solid fa-save text-xs"></i> Update Data
                        </button>
                    ) : registrationDataLocked && (
                        <button
                            type="button"
                            onClick={handleEditAccountData}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-[#0E1A3D] dark:text-[#BEC6F5] border border-purple-300 dark:border-[#0E1A3D] rounded-lg hover:bg-[#D0E9FB] dark:hover:bg-purple-900/20 transition-colors"
                        >
                            <i className="fa-solid fa-pen-to-square text-xs"></i> Edit
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Full Name *
                            {registrationDataLocked && <span className="ml-1 text-amber-500"><i className="fa-solid fa-lock text-xs"></i></span>}
                        </label>
                        <input
                            type="text"
                            value={formData.personalDetails.fullName}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        fullName: e.target.value.toUpperCase(),
                                    },
                                }))
                            }
                            readOnly={registrationDataLocked}
                            style={{ textTransform: 'uppercase' }}
                            className={`w-full px-3 py-2 border rounded-lg ${
                                registrationDataLocked
                                    ? 'border-amber-200 dark:border-amber-700/50 bg-amber-50/50 dark:bg-amber-900/10 text-gray-700 dark:text-gray-300 cursor-not-allowed'
                                    : 'border-gray-300 dark:border-gray-600 focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent'
                            }`}
                            placeholder="Enter your full name"
                        />
                        {errors["personalDetails.fullName"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["personalDetails.fullName"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Father's Name *
                        </label>
                        <input
                            type="text"
                            value={formData.personalDetails.fathersName}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        fathersName: e.target.value.toUpperCase(),
                                    },
                                }))
                            }
                            style={{ textTransform: 'uppercase' }}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter father's name"
                        />
                        {errors["personalDetails.fathersName"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["personalDetails.fathersName"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Mother's Name *
                        </label>
                        <input
                            type="text"
                            value={formData.personalDetails.mothersName}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        mothersName: e.target.value.toUpperCase(),
                                    },
                                }))
                            }
                            style={{ textTransform: 'uppercase' }}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter mother's name"
                        />
                        {errors["personalDetails.mothersName"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["personalDetails.mothersName"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Date of Birth * (DD/MM/YYYY)
                        </label>
                        <input
                            type="text"
                            value={formData.personalDetails.dateOfBirth}
                            onChange={(e) => {
                                let value = e.target.value;
                                // Allow only numbers and forward slashes
                                value = value.replace(/[^0-9/]/g, '');
                                // Auto-format as user types: DD/MM/YYYY
                                if (value.length === 2 && !value.includes('/')) {
                                    value = value + '/';
                                } else if (value.length === 5 && value.split('/').length === 2) {
                                    value = value + '/';
                                }
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        dateOfBirth: value,
                                    },
                                }));
                            }}
                            placeholder="DD/MM/YYYY"
                            maxLength={10}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                        />
                        {errors["personalDetails.dateOfBirth"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["personalDetails.dateOfBirth"]}
                            </p>
                        )}
                    </div>



                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Aadhar Number *
                        </label>
                        <input
                            type="text"
                            value={formData.personalDetails.aadharNumber}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        aadharNumber: e.target.value.replace(/\D/g, '').slice(0, 12),
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter 12-digit Aadhar number"
                            maxLength="12"
                        />
                        {errors["personalDetails.aadharNumber"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["personalDetails.aadharNumber"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Gender *
                        </label>
                        <select
                            value={formData.personalDetails.gender}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        gender: e.target.value,
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                        >
                            <option value="">Select Gender</option>
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                            <option value="Other">Other</option>
                        </select>
                        {errors["personalDetails.gender"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["personalDetails.gender"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Category *
                        </label>
                        <select
                            value={formData.personalDetails.category}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        category: e.target.value,
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                        >
                            <option value="">Select Category</option>
                            <option value="General">General</option>
                            <option value="OBC">OBC</option>
                            <option value="SC">SC</option>
                            <option value="ST">ST</option>
                            <option value="PwD">PwD</option>
                        </select>
                        {errors["personalDetails.category"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["personalDetails.category"]}
                            </p>
                        )}
                    </div>

                    {/* Admission Type (Free/Paid): same field as the choice in Course Details, so both stay in sync */}
                    {(() => {
                        const cat = formData.personalDetails.category;
                        const isScSt = ['SC', 'ST'].includes(cat);
                        const freeAllowed = isFreeAdmissionAllowed();
                        const currentAdmType = formData.courseDetails.admissionType || 'paid';
                        const setAdmissionType = (type) => setFormData(prev => ({
                            ...prev,
                            courseDetails: { ...prev.courseDetails, admissionType: type }
                        }));
                        return (
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                    Admission Type *
                                </label>
                                <div className="flex items-center gap-6 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg">
                                    <label className="flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="radio"
                                            name="admissionTypePersonal"
                                            value="paid"
                                            checked={currentAdmType === 'paid'}
                                            onChange={() => setAdmissionType('paid')}
                                            className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]"
                                        />
                                        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Paid Admission</span>
                                    </label>
                                    <label className={`flex items-center gap-2 ${freeAllowed ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}>
                                        <input
                                            type="radio"
                                            name="admissionTypePersonal"
                                            value="free"
                                            checked={currentAdmType === 'free'}
                                            disabled={!freeAllowed}
                                            onChange={() => setAdmissionType('free')}
                                            className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]"
                                        />
                                        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                                            {isScSt ? 'Free Admission' : 'Free (Kisan)'}
                                        </span>
                                    </label>
                                </div>
                                <p className="text-xs text-gray-500 dark:text-gray-300 mt-1">
                                    {!cat
                                        ? 'Select a category to see if free admission applies'
                                        : isCoursePaidOnly()
                                            ? 'The selected course is paid only'
                                            : isScSt
                                                ? 'SC/ST students are eligible for free education'
                                                : freeAllowed
                                                    ? 'General/OBC students with PM Kisan & CM Kisan enrollment are eligible for free education'
                                                    : 'Course fee as per selected course'}
                                </p>
                            </div>
                        );
                    })()}

                    {/* PM Kisan / CM Kisan numbers: General/OBC free admission, either one is mandatory */}
                    {formData.courseDetails.admissionType === 'free' && ['General', 'OBC'].includes(formData.personalDetails.category) &&
                        [['pmKisanNumber', 'PM Kisan Number'], ['cmKisanNumber', 'CM Kisan Number']].map(([field, label]) => (
                            <div key={field}>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                    {label} <span className="text-xs font-normal text-gray-500 dark:text-gray-300">(enter either one) *</span>
                                </label>
                                <input
                                    type="text"
                                    value={formData.personalDetails[field] || ''}
                                    onChange={(e) =>
                                        setFormData((prev) => ({
                                            ...prev,
                                            personalDetails: {
                                                ...prev.personalDetails,
                                                [field]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20),
                                            },
                                        }))
                                    }
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                    placeholder="e.g. UP89G70308900G"
                                    maxLength="20"
                                />
                                <p className="text-xs text-gray-500 dark:text-gray-300 mt-1">Up to 20 capital letters and digits</p>
                                {field === 'pmKisanNumber' && errors["personalDetails.kisanNumber"] && (
                                    <p className="text-red-500 text-sm mt-1">{errors["personalDetails.kisanNumber"]}</p>
                                )}
                            </div>
                        ))}

                    {/* OTR number: mandatory for free admission. APAAR ID: optional */}
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            OTR Number {formData.courseDetails.admissionType === 'free'
                                ? '*'
                                : <span className="text-xs font-normal text-gray-500 dark:text-gray-300">(optional, mandatory for free admission)</span>}
                        </label>
                        <input
                            type="text"
                            value={formData.personalDetails.otrNumber || ''}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        otrNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20),
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter OTR (One Time Registration) number"
                            maxLength="20"
                        />
                        {errors["personalDetails.otrNumber"] && (
                            <p className="text-red-500 text-sm mt-1">{errors["personalDetails.otrNumber"]}</p>
                        )}
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            APAAR ID <span className="text-xs font-normal text-gray-500 dark:text-gray-300">(optional)</span>
                        </label>
                        <input
                            type="text"
                            value={formData.personalDetails.apaarId || ''}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    personalDetails: {
                                        ...prev.personalDetails,
                                        apaarId: e.target.value.replace(/\D/g, '').slice(0, 12),
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter 12-digit APAAR ID"
                            maxLength="12"
                        />
                        {errors["personalDetails.apaarId"] && (
                            <p className="text-red-500 text-sm mt-1">{errors["personalDetails.apaarId"]}</p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Nationality *
                        </label>
                        <select
                            value={['Indian', ''].includes(formData.personalDetails.nationality || '') ? (formData.personalDetails.nationality || '') : 'Other'}
                            onChange={(e) => setPersonal({ nationality: e.target.value === 'Other' ? ' ' : e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                        >
                            <option value="Indian">Indian</option>
                            <option value="Other">Other</option>
                        </select>
                        {!['Indian', ''].includes(formData.personalDetails.nationality || '') && (
                            <input
                                type="text"
                                value={(formData.personalDetails.nationality || '').trim()}
                                onChange={(e) => setPersonal({ nationality: e.target.value.toUpperCase() || ' ' })}
                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent mt-2"
                                placeholder="Enter nationality"
                            />
                        )}
                        {errors["personalDetails.nationality"] && (
                            <p className="text-red-500 text-sm mt-1">{errors["personalDetails.nationality"]}</p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Marital Status *
                        </label>
                        <select
                            value={formData.personalDetails.maritalStatus || ''}
                            onChange={(e) => setPersonal({ maritalStatus: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                        >
                            <option value="">Select</option>
                            <option value="Unmarried">Unmarried</option>
                            <option value="Married">Married</option>
                        </select>
                        {errors["personalDetails.maritalStatus"] && (
                            <p className="text-red-500 text-sm mt-1">{errors["personalDetails.maritalStatus"]}</p>
                        )}
                    </div>

                    {/* Disability: the certificate upload appears in Document Upload when Yes */}
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Person with Disability? *
                        </label>
                        <div className="flex items-center gap-6 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg">
                            {[[false, 'No'], [true, 'Yes']].map(([value, text]) => (
                                <label key={text} className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="radio"
                                        name="hasDisability"
                                        checked={!!formData.personalDetails.hasDisability === value}
                                        onChange={() => setPersonal(value ? { hasDisability: true } : { hasDisability: false, disabilityType: '', disabilityPercentage: '' })}
                                        className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]"
                                    />
                                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{text}</span>
                                </label>
                            ))}
                        </div>
                        {formData.personalDetails.hasDisability && (
                            <p className="text-xs text-gray-500 dark:text-gray-300 mt-1">Upload the disability certificate (UDID card) in Document Upload below.</p>
                        )}
                    </div>
                    {formData.personalDetails.hasDisability && (
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Type of Disability *</label>
                                <select
                                    value={formData.personalDetails.disabilityType || ''}
                                    onChange={(e) => setPersonal({ disabilityType: e.target.value })}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                >
                                    <option value="">Select</option>
                                    {['Locomotor', 'Visual', 'Hearing', 'Speech and Language', 'Intellectual / Learning', 'Multiple', 'Other'].map((t) => (
                                        <option key={t} value={t}>{t}</option>
                                    ))}
                                </select>
                                {errors["personalDetails.disabilityType"] && (
                                    <p className="text-red-500 text-sm mt-1">{errors["personalDetails.disabilityType"]}</p>
                                )}
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Disability %</label>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={formData.personalDetails.disabilityPercentage ?? ''}
                                    onChange={(e) => setPersonal({ disabilityPercentage: e.target.value.replace(/\D/g, '').slice(0, 3) })}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                    placeholder="e.g. 40"
                                />
                            </div>
                        </div>
                    )}

                    {/* Ex-serviceman: the certificate upload appears in Document Upload when Yes */}
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Ex-Serviceman (or ward of one)? *
                        </label>
                        <div className="flex items-center gap-6 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg">
                            {[[false, 'No'], [true, 'Yes']].map(([value, text]) => (
                                <label key={text} className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="radio"
                                        name="isExServiceman"
                                        checked={!!formData.personalDetails.isExServiceman === value}
                                        onChange={() => setPersonal(value ? { isExServiceman: true } : { isExServiceman: false, exServicemanRelation: '' })}
                                        className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]"
                                    />
                                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{text}</span>
                                </label>
                            ))}
                        </div>
                        {formData.personalDetails.isExServiceman && (
                            <p className="text-xs text-gray-500 dark:text-gray-300 mt-1">Upload the discharge certificate, PPO or ex-serviceman ID card (for a ward: the Zilla Sainik Board dependent certificate) in Document Upload below.</p>
                        )}
                    </div>
                    {formData.personalDetails.isExServiceman && (
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Who is the ex-serviceman? *</label>
                            <select
                                value={formData.personalDetails.exServicemanRelation || ''}
                                onChange={(e) => setPersonal({ exServicemanRelation: e.target.value })}
                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            >
                                <option value="">Select</option>
                                <option value="Self">The applicant</option>
                                <option value="Ward / Dependent">Parent / spouse (applicant is a ward or dependent)</option>
                            </select>
                            {errors["personalDetails.exServicemanRelation"] && (
                                <p className="text-red-500 text-sm mt-1">{errors["personalDetails.exServicemanRelation"]}</p>
                            )}
                        </div>
                    )}
                </div>
            </motion.div>


            {/* Contact Details Section */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="space-y-6"
            >
                <div className="border-b border-gray-200 dark:border-gray-700 pb-4 flex items-center justify-between">
                    <div>
                        <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                            <span className="bg-[#D0E9FB] dark:bg-[#122048] text-[#0E1A3D] dark:text-[#C084FC] rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold mr-3">2</span>
                            Contact Details
                            {registrationDataLocked && (
                                <span className="ml-2 inline-flex items-center gap-1 text-xs font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 px-2 py-0.5 rounded-full">
                                    <i className="fa-solid fa-lock text-[10px]"></i> From Registration
                                </span>
                            )}
                        </h3>
                        <p className="text-gray-600 dark:text-gray-300 mt-1">Address and contact information</p>
                    </div>
                    {!registrationDataLocked && isEditingAccountData ? (
                        <button
                            type="button"
                            onClick={handleUpdateAccountData}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-green-600 border border-transparent rounded-lg hover:bg-green-700 transition-colors"
                        >
                            <i className="fa-solid fa-save text-xs"></i> Update Data
                        </button>
                    ) : registrationDataLocked && (
                        <button
                            type="button"
                            onClick={handleEditAccountData}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-[#0E1A3D] dark:text-[#BEC6F5] border border-purple-300 dark:border-[#0E1A3D] rounded-lg hover:bg-[#D0E9FB] dark:hover:bg-purple-900/20 transition-colors"
                        >
                            <i className="fa-solid fa-pen-to-square text-xs"></i> Edit
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Phone Number *
                            {registrationDataLocked && <span className="ml-1 text-amber-500"><i className="fa-solid fa-lock text-xs"></i></span>}
                        </label>
                        <input
                            type="tel"
                            value={formData.contactDetails.primaryPhone}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    contactDetails: {
                                        ...prev.contactDetails,
                                        primaryPhone: e.target.value.replace(/\D/g, '').slice(0, 10),
                                    },
                                }))
                            }
                            readOnly={registrationDataLocked}
                            className={`w-full px-3 py-2 border rounded-lg ${
                                registrationDataLocked
                                    ? 'border-amber-200 dark:border-amber-700/50 bg-amber-50/50 dark:bg-amber-900/10 text-gray-700 dark:text-gray-300 cursor-not-allowed'
                                    : 'border-gray-300 dark:border-gray-600 focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent'
                            }`}
                            placeholder="Enter 10-digit phone number"
                            maxLength="10"
                        />
                        {errors["contactDetails.primaryPhone"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["contactDetails.primaryPhone"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            WhatsApp Number
                        </label>
                        <input
                            type="tel"
                            value={formData.contactDetails.whatsappNumber}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    contactDetails: {
                                        ...prev.contactDetails,
                                        whatsappNumber: e.target.value.replace(/\D/g, '').slice(0, 10),
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter WhatsApp number (optional)"
                            maxLength="10"
                        />
                    </div>

                    <div className={userRole !== 'student' ? '' : 'md:col-span-2'}>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Email Address *
                            {registrationDataLocked && <span className="ml-1 text-amber-500"><i className="fa-solid fa-lock text-xs"></i></span>}
                        </label>
                        <input
                            type="email"
                            value={formData.contactDetails.email}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    contactDetails: {
                                        ...prev.contactDetails,
                                        email: e.target.value.toLowerCase(),
                                    },
                                }))
                            }
                            readOnly={registrationDataLocked}
                            className={`w-full px-3 py-2 border rounded-lg ${
                                registrationDataLocked
                                    ? 'border-amber-200 dark:border-amber-700/50 bg-amber-50/50 dark:bg-amber-900/10 text-gray-700 dark:text-gray-300 cursor-not-allowed'
                                    : 'border-gray-300 dark:border-gray-600 focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent'
                            }`}
                            style={{ textTransform: 'lowercase' }}
                            placeholder="Enter email address"
                        />
                        {errors["contactDetails.email"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["contactDetails.email"]}
                            </p>
                        )}
                    </div>

                    {userRole !== 'student' && (
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                Login Password (For Student)
                            </label>
                            <input
                                type="text"
                                value={formData.password}
                                onChange={(e) =>
                                    setFormData((prev) => ({
                                        ...prev,
                                        password: e.target.value,
                                    }))
                                }
                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                placeholder="Default: Swagat@1926"
                            />
                            {errors["password"] && (
                                <p className="text-red-500 text-sm mt-1">
                                    {errors["password"]}
                                </p>
                            )}
                        </div>
                    )}

                    <h4 className="md:col-span-2 pt-2 text-base font-semibold text-gray-900 dark:text-white">Permanent Address</h4>
                    <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Street Address *
                        </label>
                        <input
                            type="text"
                            value={formData.contactDetails.permanentAddress.street}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    contactDetails: {
                                        ...prev.contactDetails,
                                        permanentAddress: {
                                            ...prev.contactDetails.permanentAddress,
                                            street: e.target.value.toUpperCase(),
                                        },
                                    },
                                }))
                            }
                            style={{ textTransform: 'uppercase' }}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter street address"
                        />
                        {errors["contactDetails.permanentAddress.street"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["contactDetails.permanentAddress.street"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            City *
                        </label>
                        <input
                            type="text"
                            value={formData.contactDetails.permanentAddress.city}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    contactDetails: {
                                        ...prev.contactDetails,
                                        permanentAddress: {
                                            ...prev.contactDetails.permanentAddress,
                                            city: e.target.value.toUpperCase(),
                                            district: prev.contactDetails.permanentAddress.district || "",
                                        },
                                    },
                                }))
                            }
                            style={{ textTransform: 'uppercase' }}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter city"
                        />
                        {errors["contactDetails.permanentAddress.city"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["contactDetails.permanentAddress.city"]}
                            </p>
                        )}
                    </div>

                    <div id="district-field-container">
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            District *
                        </label>
                        <input
                            id="district-input-field"
                            type="text"
                            name="district"
                            value={formData.contactDetails.permanentAddress.district || ""}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    contactDetails: {
                                        ...prev.contactDetails,
                                        permanentAddress: {
                                            ...prev.contactDetails.permanentAddress,
                                            city: prev.contactDetails.permanentAddress.city || "",
                                            district: e.target.value.toUpperCase(),
                                            state: prev.contactDetails.permanentAddress.state || "",
                                            pincode: prev.contactDetails.permanentAddress.pincode || "",
                                        },
                                    },
                                }))
                            }
                            style={{ textTransform: 'uppercase' }}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter district"
                            required
                        />
                        {errors["contactDetails.permanentAddress.district"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["contactDetails.permanentAddress.district"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            State *
                        </label>
                        <input
                            type="text"
                            value={formData.contactDetails.permanentAddress.state}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    contactDetails: {
                                        ...prev.contactDetails,
                                        permanentAddress: {
                                            ...prev.contactDetails.permanentAddress,
                                            state: e.target.value.toUpperCase(),
                                        },
                                    },
                                }))
                            }
                            style={{ textTransform: 'uppercase' }}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter state"
                        />
                        {errors["contactDetails.permanentAddress.state"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["contactDetails.permanentAddress.state"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Pincode *
                        </label>
                        <input
                            type="text"
                            value={formData.contactDetails.permanentAddress.pincode}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    contactDetails: {
                                        ...prev.contactDetails,
                                        permanentAddress: {
                                            ...prev.contactDetails.permanentAddress,
                                            pincode: e.target.value.replace(/\D/g, '').slice(0, 6),
                                        },
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter 6-digit pincode"
                            maxLength="6"
                        />
                        {errors["contactDetails.permanentAddress.pincode"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["contactDetails.permanentAddress.pincode"]}
                            </p>
                        )}
                    </div>

                    <div className="md:col-span-2 pt-2 flex flex-wrap items-center justify-between gap-3">
                        <h4 className="text-base font-semibold text-gray-900 dark:text-white">Present Address</h4>
                        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={!!formData.contactDetails.presentSameAsPermanent}
                                onChange={(e) => setFormData((prev) => ({ ...prev, contactDetails: { ...prev.contactDetails, presentSameAsPermanent: e.target.checked } }))}
                                className="w-4 h-4"
                            />
                            Same as permanent address
                        </label>
                    </div>
                    {!formData.contactDetails.presentSameAsPermanent && (
                        <>
                            <div className="md:col-span-2">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Street Address *</label>
                                <input
                                    type="text"
                                    value={formData.contactDetails.currentAddress?.street || ''}
                                    onChange={(e) => setPresent({ street: e.target.value.toUpperCase() })}
                                    style={{ textTransform: 'uppercase' }}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                    placeholder="Enter street address"
                                />
                                {errors["contactDetails.currentAddress.street"] && (
                                    <p className="text-red-500 text-sm mt-1">{errors["contactDetails.currentAddress.street"]}</p>
                                )}
                            </div>
                            <div className="">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">City *</label>
                                <input
                                    type="text"
                                    value={formData.contactDetails.currentAddress?.city || ''}
                                    onChange={(e) => setPresent({ city: e.target.value.toUpperCase() })}
                                    style={{ textTransform: 'uppercase' }}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                    placeholder="Enter city"
                                />
                                {errors["contactDetails.currentAddress.city"] && (
                                    <p className="text-red-500 text-sm mt-1">{errors["contactDetails.currentAddress.city"]}</p>
                                )}
                            </div>
                            <div className="">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">District *</label>
                                <input
                                    type="text"
                                    value={formData.contactDetails.currentAddress?.district || ''}
                                    onChange={(e) => setPresent({ district: e.target.value.toUpperCase() })}
                                    style={{ textTransform: 'uppercase' }}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                    placeholder="Enter district"
                                />
                                {errors["contactDetails.currentAddress.district"] && (
                                    <p className="text-red-500 text-sm mt-1">{errors["contactDetails.currentAddress.district"]}</p>
                                )}
                            </div>
                            <div className="">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">State *</label>
                                <input
                                    type="text"
                                    value={formData.contactDetails.currentAddress?.state || ''}
                                    onChange={(e) => setPresent({ state: e.target.value.toUpperCase() })}
                                    style={{ textTransform: 'uppercase' }}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                    placeholder="Enter state"
                                />
                                {errors["contactDetails.currentAddress.state"] && (
                                    <p className="text-red-500 text-sm mt-1">{errors["contactDetails.currentAddress.state"]}</p>
                                )}
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Pincode *</label>
                                <input
                                    type="text"
                                    value={formData.contactDetails.currentAddress?.pincode || ''}
                                    onChange={(e) => setPresent({ pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                                    placeholder="Enter 6-digit pincode"
                                    maxLength="6"
                                />
                                {errors["contactDetails.currentAddress.pincode"] && (
                                    <p className="text-red-500 text-sm mt-1">{errors["contactDetails.currentAddress.pincode"]}</p>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </motion.div>

            {/* Course Selection Section */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="space-y-6"
            >
                <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
                    <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                        <span className="bg-[#D0E9FB] dark:bg-[#122048] text-[#0E1A3D] dark:text-[#C084FC] rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold mr-3">3</span>
                        Course Selection
                    </h3>
                    <p className="text-gray-600 dark:text-gray-300 mt-1">Enter institution and course details</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Institution Name *
                        </label>
                        <select
                            value={formData.courseDetails.selectedCollege}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    courseDetails: {
                                        ...prev.courseDetails,
                                        selectedCollege: e.target.value,
                                        selectedCourse: "", // Reset course when college changes
                                        session: "",
                                        stream: "", // Reset stream when college changes
                                        campus: "", // Reset campus when college changes
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                            required
                            disabled={loadingColleges}
                        >
                            <option value="">{loadingColleges ? "Loading institutions..." : "Select Institution"}</option>
                            {colleges.map((college) => (
                                <option key={college._id} value={college._id}>
                                    {college.name}
                                </option>
                            ))}
                        </select>
                        {errors["courseDetails.selectedCollege"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["courseDetails.selectedCollege"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Course Name *
                        </label>
                        <select
                            value={formData.courseDetails.selectedCourse}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    courseDetails: {
                                        ...prev.courseDetails,
                                        selectedCourse: e.target.value,
                                        session: "",
                                        stream: "", // Reset stream when course changes
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                            required
                            disabled={!formData.courseDetails.selectedCollege || getCoursesForCollege().length === 0}
                        >
                            <option value="">
                                {!formData.courseDetails.selectedCollege
                                    ? "Select institution first"
                                    : getCoursesForCollege().length === 0
                                        ? "No courses available"
                                        : "Select Course"}
                            </option>
                            {getCoursesForCollege().map((course) => (
                                <option key={course._id} value={course.courseName}>
                                    {course.courseName}
                                </option>
                            ))}
                        </select>
                        {errors["courseDetails.selectedCourse"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["courseDetails.selectedCourse"]}
                            </p>
                        )}
                    </div>

                    {/* Campus Selection - In same row */}
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            <i className="fa-solid fa-building mr-2 text-[#0E1A3D] dark:text-[#BEC6F5]"></i>
                            Campus *
                        </label>
                        <select
                            value={formData.courseDetails.campus || ""}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    courseDetails: {
                                        ...prev.courseDetails,
                                        campus: e.target.value,
                                    },
                                }))
                            }
                            className={`w-full px-3 py-2 border-2 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-[#0E1A3D] transition-all ${
                                !formData.courseDetails.selectedCollege 
                                    ? 'border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-[#122048] text-gray-400' 
                                    : getCampusesForCollege().length > 0
                                        ? 'border-purple-300 dark:border-[#0E1A3D] bg-white dark:bg-gray-700 text-gray-900 dark:text-white'
                                        : 'border-yellow-300 dark:border-yellow-600 bg-yellow-50 dark:bg-yellow-900/20 text-gray-700 dark:text-gray-300'
                            }`}
                            required
                            disabled={!formData.courseDetails.selectedCollege}
                        >
                            <option value="">
                                {!formData.courseDetails.selectedCollege
                                    ? "Select institution first"
                                    : getCampusesForCollege().length === 0
                                        ? "No campuses available"
                                        : "Select Campus"}
                            </option>
                            {getCampusesForCollege().length > 0 && getCampusesForCollege().map((campus) => (
                                <option key={campus._id} value={campus._id}>
                                    {campus.name} {campus.code ? `(${campus.code})` : ''}
                                </option>
                            ))}
                        </select>
                        {getCampusesForCollege().length === 0 && formData.courseDetails.selectedCollege && (
                            <p className="text-yellow-600 dark:text-yellow-400 text-xs mt-1">
                                <i className="fa-solid fa-info-circle mr-1"></i>
                                No campuses available
                            </p>
                        )}
                        {errors["courseDetails.campus"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["courseDetails.campus"]}
                            </p>
                        )}
                    </div>
                </div>

                {/* Category / session / semesters / duration: read-only, from the selected course */}
                {getSelectedCourseData() && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 p-4 rounded-lg bg-gray-50 dark:bg-[#0A1430]">
                        <CourseCategoryDetails
                            details={{
                                ...getSelectedCourseData(),
                                session: getSessionOptions().length === 1 ? getSessionOptions()[0] : formData.courseDetails.session
                            }}
                            sessionOptions={getSessionOptions()}
                            onSessionChange={(session) => setFormData(prev => ({ ...prev, courseDetails: { ...prev.courseDetails, session } }))}
                            sessionError={errors["courseDetails.session"]}
                        />
                    </div>
                )}

                {/* Stream Field - Below the three columns */}
                {getStreamsForCourse().length > 0 && (
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Stream (Optional)
                        </label>
                        <select
                            value={formData.courseDetails.stream}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    courseDetails: {
                                        ...prev.courseDetails,
                                        stream: e.target.value,
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                        >
                            <option value="">Select Stream (Optional)</option>
                            {getStreamsForCourse().map((stream, index) => {
                                const streamName = typeof stream === 'string' ? stream : stream.name;
                                const streamPrice = typeof stream === 'object' && stream.price !== undefined ? stream.price : null;
                                return (
                                    <option key={index} value={streamName}>
                                        {streamName} {streamPrice !== null && streamPrice > 0 ? `- ₹${streamPrice}` : ''}
                                    </option>
                                );
                            })}
                        </select>
                    </div>
                )}

                {/* Board / university of the course being applied for */}
                <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        Board / University of this course *
                    </label>
                    <input
                        type="text"
                        list="current-course-boards"
                        value={formData.courseDetails.board || ''}
                        onChange={(e) => setFormData((prev) => ({ ...prev, courseDetails: { ...prev.courseDetails, board: e.target.value } }))}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                        placeholder="e.g. CHSE Odisha"
                    />
                    <datalist id="current-course-boards">
                        {(catalog.boards || []).map((b) => <option key={b} value={b} />)}
                    </datalist>
                    {errors["courseDetails.board"] && (
                        <p className="text-red-500 text-sm mt-1">{errors["courseDetails.board"]}</p>
                    )}
                </div>

                {/* Course Fee Display */}
                {formData.courseDetails.selectedCourse && getSelectedCourseFee() !== null && (
                    <div className="mt-4 p-4 bg-[#D0E9FB] dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-lg flex items-center gap-3">
                        <i className="fa-solid fa-indian-rupee-sign text-[#004D98] dark:text-[#60A5FA] text-lg"></i>
                        <div>
                            <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Course Fee</p>
                            <p className="text-xl font-bold text-[#003B75] dark:text-blue-300">
                                ₹{getSelectedCourseFee().toLocaleString('en-IN')}
                            </p>
                        </div>
                    </div>
                )}

                {/* Admission Type Selection (Free/Paid) */}
                {formData.courseDetails.selectedCollege && (() => {
                  const cat = formData.personalDetails.category;
                  const isScSt = ['SC', 'ST'].includes(cat);
                  const isKisanEligible = ['General', 'OBC'].includes(cat);
                  const currentAdmType = formData.courseDetails.admissionType || 'paid';
                  const paidOnly = isCoursePaidOnly();

                  // Force state to 'paid' if not eligible for free or if course/stream is strictly paid
                  if ((!isScSt && !isKisanEligible && currentAdmType !== 'paid') || (paidOnly && currentAdmType !== 'paid')) {
                    setTimeout(() => setFormData(prev => ({
                      ...prev,
                      courseDetails: { ...prev.courseDetails, admissionType: 'paid' }
                    })), 0);
                  }

                  // Don't render the UI block at all if it's strictly paid
                  if (paidOnly) {
                      return null;
                  }

                  return (
                    <div className="md:col-span-3 mt-4 border border-gray-200 dark:border-gray-700 rounded-xl p-5 bg-gray-50 dark:bg-[#122048]/50">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                            <i className="fa-solid fa-graduation-cap text-[#0E1A3D]"></i>
                            Admission Type
                          </h4>
                          {isScSt && (
                            <p className="text-xs text-gray-500 dark:text-gray-300 mt-0.5">
                              SC/ST students are eligible for free education
                            </p>
                          )}
                          {isKisanEligible && (
                            <p className="text-xs text-gray-500 dark:text-gray-300 mt-0.5">
                              General/OBC students with PM Kisan & CM Kisan enrollment are eligible for free education
                            </p>
                          )}
                          {!isScSt && !isKisanEligible && (
                            <p className="text-xs text-gray-500 dark:text-gray-300 mt-0.5">
                              Course fee as per selected course
                            </p>
                          )}
                        </div>

                        {/* Everyone can choose Paid or Free */}
                        {(isScSt || isKisanEligible) && (
                          <div className="flex items-center gap-6">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name="admissionType"
                                value="paid"
                                checked={currentAdmType === 'paid'}
                                onChange={() => setFormData(prev => ({
                                  ...prev,
                                  courseDetails: { ...prev.courseDetails, admissionType: 'paid' }
                                }))}
                                className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]"
                              />
                              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Paid Admission</span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="radio"
                                name="admissionType"
                                value="free"
                                checked={currentAdmType === 'free'}
                                onChange={() => setFormData(prev => ({
                                  ...prev,
                                  courseDetails: { ...prev.courseDetails, admissionType: 'free' }
                                }))}
                                className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]"
                              />
                              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                                {isScSt ? 'Free Admission' : 'Free (Kisan)'}
                              </span>
                            </label>
                          </div>
                        )}

                        {/* Others: auto-locked to Paid */}
                        {!isScSt && !isKisanEligible && (
                          <span className="inline-flex items-center gap-2 px-4 py-2 bg-[#004D98] text-white text-sm font-semibold rounded-full shadow">
                            <i className="fa-solid fa-indian-rupee-sign"></i> Paid Admission
                          </span>
                        )}
                      </div>

                      {/* Document hint based on type */}
                      <div className={`mt-3 text-xs rounded-lg px-3 py-2 ${
                        currentAdmType === 'free'
                          ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300'
                          : 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300'
                      }`}>
                        {currentAdmType === 'paid' && (
                          <><i className="fa-solid fa-circle-info mr-1"></i> Required: Passport Photo, Aadhar Card{qualificationDocsHint}. <strong>Add all Qualification Documents as per your Course.</strong></>
                        )}
                        {currentAdmType === 'free' && ['SC', 'ST'].includes(cat) && (
                          <><i className="fa-solid fa-circle-info mr-1"></i> Required: Passport Photo, Aadhar Card{qualificationDocsHint}, Caste Certificate, Income Certificate, Resident Certificate.</>
                        )}
                        {currentAdmType === 'free' && ['General', 'OBC'].includes(cat) && (
                          <><i className="fa-solid fa-circle-info mr-1"></i> Required: Passport Photo, Aadhar Card{qualificationDocsHint}, Caste Certificate, Income Certificate, Resident Certificate, <strong>EITHER PM Kisan Number OR CM Kisan Number (any one is mandatory).</strong></>
                        )}
                      </div>
                    </div>
                  );
                })()}
            </motion.div>

            {(formData.referralCode || referralMode) && (
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.25 }}
                    className="space-y-6"
                >
                    <div className="bg-gray-50/50 dark:bg-[#122048]/30 p-6 rounded-xl border border-gray-100 dark:border-gray-700/50">
                        <div className="flex items-center gap-3 mb-6">
                            <div className="p-2 bg-indigo-100 dark:bg-[#122048]/30 rounded-lg">
                                <i className="fa-solid fa-gift text-[#0E1A3D] dark:text-[#BEC6F5]"></i>
                            </div>
                            <div>
                                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                                    {referralMode ? 'Your Referral Code (Pre-Applied)' : 'Referral Code Applied'}
                                </h3>
                                <p className="text-sm text-gray-500 dark:text-gray-300">
                                    {referralMode
                                        ? 'This application will be counted under your referrals.'
                                        : 'A referral code has been linked to this application.'}
                                </p>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <input
                                    type="text"
                                    value={formData.referralCode}
                                    disabled
                                    className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-100 dark:bg-[#122048] text-gray-500 dark:text-gray-300 font-mono tracking-widest cursor-not-allowed"
                                />
                            </div>
                        </div>
                    </div>
                </motion.div>
            )}


            {/* Guardian Details Section */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="space-y-6"
            >
                <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
                    <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                        <span className="bg-[#D0E9FB] dark:bg-[#122048] text-[#0E1A3D] dark:text-[#C084FC] rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold mr-3">4</span>
                        Guardian Details
                    </h3>
                    <p className="text-gray-600 dark:text-gray-300 mt-1">Parent/Guardian information</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Guardian Name *
                        </label>
                        <input
                            type="text"
                            value={formData.guardianDetails.guardianName}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    guardianDetails: {
                                        ...prev.guardianDetails,
                                        guardianName: e.target.value.toUpperCase(),
                                    },
                                }))
                            }
                            style={{ textTransform: 'uppercase' }}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter guardian name"
                        />
                        {errors["guardianDetails.guardianName"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["guardianDetails.guardianName"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Relationship *
                        </label>
                        <select
                            value={formData.guardianDetails.relationship}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    guardianDetails: {
                                        ...prev.guardianDetails,
                                        relationship: e.target.value,
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                        >
                            <option value="">Select Relationship</option>
                            <option value="Father">Father</option>
                            <option value="Mother">Mother</option>
                            <option value="Brother">Brother</option>
                            <option value="Sister">Sister</option>
                            <option value="Uncle">Uncle</option>
                            <option value="Aunt">Aunt</option>
                            <option value="Grandfather">Grandfather</option>
                            <option value="Grandmother">Grandmother</option>
                            <option value="Other">Other</option>
                        </select>
                        {errors["guardianDetails.relationship"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["guardianDetails.relationship"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Guardian Phone *
                        </label>
                        <input
                            type="tel"
                            value={formData.guardianDetails.guardianPhone}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    guardianDetails: {
                                        ...prev.guardianDetails,
                                        guardianPhone: e.target.value.replace(/\D/g, '').slice(0, 10),
                                    },
                                }))
                            }
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter guardian phone number"
                            maxLength="10"
                        />
                        {errors["guardianDetails.guardianPhone"] && (
                            <p className="text-red-500 text-sm mt-1">
                                {errors["guardianDetails.guardianPhone"]}
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                            Guardian Email (Optional)
                        </label>
                        <input
                            type="email"
                            value={formData.guardianDetails.guardianEmail}
                            onChange={(e) =>
                                setFormData((prev) => ({
                                    ...prev,
                                    guardianDetails: {
                                        ...prev.guardianDetails,
                                        guardianEmail: e.target.value.toLowerCase(),
                                    },
                                }))
                            }
                            style={{ textTransform: 'lowercase' }}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent"
                            placeholder="Enter guardian email (optional)"
                        />
                    </div>
                </div>
            </motion.div>

            {/* Previous Qualifications (page 3 of the PDF) */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.35 }}
            >
                <AcademicQualificationsSection
                    number={5}
                    qualifications={formData.academicQualifications || []}
                    onChange={(academicQualifications) => setFormData((prev) => ({ ...prev, academicQualifications }))}
                    catalog={catalog}
                    admissionLevel={admissionLevel}
                    courseChosen={!!getSelectedCourseData()}
                    errors={errors}
                    disabled={isLocked}
                />
            </motion.div>

            {/* Document Upload Section */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.4 }}
                className="space-y-6 mb-12"
            >
                <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
                    <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                        <span className="bg-[#D0E9FB] dark:bg-[#122048] text-[#0E1A3D] dark:text-[#C084FC] rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold mr-3">6</span>
                        Document Upload
                    </h3>
                    <p className="text-gray-600 dark:text-gray-300 mt-1">Upload required documents</p>
                </div>

                <div className="pb-8">
                    <SimpleDocumentUpload
                        onDocumentsChange={(documents) => {
                            console.log('📋 Form received documents update:', documents);
                            console.log('📋 Document count:', Object.keys(documents).length);
                            console.log('📋 Document keys:', Object.keys(documents));

                            setFormData((prev) => ({
                                ...prev,
                                documents: documents,
                            }));

                            // Persist uploads to the draft immediately so they aren't lost if the final save/submit fails
                            if (application?.applicationId && application.status === 'DRAFT') {
                                api.put(`/api/student-application/${application.applicationId}/save-draft`, { data: { documents } })
                                    .catch((err) => console.warn('Could not save documents to draft:', err?.response?.data || err?.message));
                            }
                        }}
                        initialDocuments={formData.documents}
                        isRequired={true}
                        admissionType={formData.courseDetails.admissionType || 'paid'}
                        category={formData.personalDetails.category || 'General'}
                        admissionLevel={admissionLevel}
                        hasDisability={!!formData.personalDetails.hasDisability}
                        isExServiceman={!!formData.personalDetails.isExServiceman}
                    />
                </div>
            </motion.div>

            {/* Photo & Undertaking (page 2 of the PDF) */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.45 }}
            >
                <UndertakingSection
                    number={7}
                    undertaking={formData.undertaking || {}}
                    onChange={updateUndertaking}
                    userRole={userRole}
                    referralMode={referralMode}
                    agentName={userRole === 'agent' ? (user?.fullName || '') : (formData.undertaking?.agentName || '')}
                    studentInfo={{
                        studentName: formData.personalDetails.fullName,
                        fathersName: formData.personalDetails.fathersName,
                        gender: formData.personalDetails.gender,
                        courseName: formData.courseDetails.selectedCourse,
                        institutionName: colleges.find(c => c._id === formData.courseDetails.selectedCollege)?.name,
                        session: formData.courseDetails.session || (getSessionOptions().length === 1 ? getSessionOptions()[0] : ''),
                    }}
                    errors={errors}
                    disabled={isLocked}
                    promptForPhoto={userRole === 'student' && !referralMode && formReady && !isLocked}
                />
            </motion.div>

            {/* Terms and Conditions Section */}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
                className="space-y-6"
            >
                <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
                    <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                        <span className="bg-[#D0E9FB] dark:bg-[#122048] text-[#0E1A3D] dark:text-[#C084FC] rounded-full w-8 h-8 flex items-center justify-center text-sm font-bold mr-3">8</span>
                        Terms and Conditions
                    </h3>
                    <p className="text-gray-600 dark:text-gray-300 mt-1">Review and accept terms</p>
                </div>

                <TermsAndConditions
                    accepted={formData.termsAccepted}
                    onAccept={(accepted) =>
                        setFormData((prev) => ({ ...prev, termsAccepted: accepted }))
                    }
                />
                {errors["termsAccepted"] && (
                    <p className="text-red-500 text-sm mt-2">
                        {errors["termsAccepted"]}
                    </p>
                )}
            </motion.div>
        </div>
    );

    if (checkingSettings) {
        return (
            <div className="flex justify-center items-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0E1A3D]"></div>
            </div>
        );
    }

    if (!allowRegistration && userRole !== 'superadmin') {
        return (
            <div className="max-w-4xl mx-auto p-6 mt-12 text-center">
                <div className="bg-white dark:bg-[#122048] rounded-lg shadow-lg p-12 border border-gray-200 dark:border-gray-700">
                    <h2 className="text-3xl font-extrabold text-gray-900 dark:text-white mb-4">
                        Registrations Closed
                    </h2>
                    <p className="text-lg text-gray-600 dark:text-gray-300">
                        Currently we are not taking new registrations. Admissions are closed for this season.
                    </p>
                </div>
            </div>
        );
    }

    // Edit lock (same rule as the backend): once review starts the student can no longer change anything
    const isLocked = !referralMode && !!application?.status && !canEditApplication(userRole, application.status, userRole === 'staff' && hasPower(user, 'edit_any_status'));

    return (
        <div className="max-w-4xl mx-auto p-6">
            {showTitle && (
                <div className="text-center mb-8">
                    <h2 className="text-3xl font-bold text-gray-900 dark:text-white">
                        {userRole === "student"
                            ? "Complete Registration"
                            : "New Student Registration"}
                    </h2>
                    <p className="text-gray-600 dark:text-gray-300 mt-2">
                        {userRole === "student"
                            ? "Complete your registration to access all features"
                            : "Register a new student in the system"}
                    </p>
                </div>
            )}


            {isLocked && (
                <div className="mb-6 p-4 rounded-lg border border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-900/20 text-sm text-yellow-800 dark:text-yellow-200">
                    <i className="fa-solid fa-lock mr-2" aria-hidden="true"></i>
                    Your application is {application.status === 'UNDER_REVIEW' ? 'under review' : application.status.toLowerCase().replace('_', ' ')}. It can no longer be edited and documents can no longer be changed.
                </div>
            )}

            <div className="bg-white dark:bg-[#122048] rounded-lg shadow-lg p-6 space-y-8">
                {/* Form Content */}
                <fieldset disabled={isLocked} className={isLocked ? 'opacity-75' : ''}>
                    {renderForm()}
                </fieldset>

                {/* PDF Section */}
                {renderPDFSection()}

                {/* PDF Generator Modal */}
                {showPDFGenerator && (
                    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                        <div className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
                            <ApplicationPDFGenerator
                                formData={formData}
                                application={application}
                                onPDFGenerated={handlePDFGenerated}
                                onCancel={() => setShowPDFGenerator(false)}
                            />
                        </div>
                    </div>
                )}

                {/* Action Buttons */}
                {!isLocked && (
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.6 }}
                    className="flex flex-col sm:flex-row justify-between items-center space-y-4 sm:space-y-0 sm:space-x-4 pt-6 border-t border-gray-200 dark:border-gray-700"
                >
                    <button
                        type="button"
                        onClick={saveDraft}
                        disabled={saving}
                        className="w-full sm:w-auto px-6 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {saving ? "Saving..." : "Save Draft"}
                    </button>

                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={loading || !formData.termsAccepted}
                        className="w-full sm:w-auto px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {loading ? "Submitting..." : "Submit Application"}
                    </button>
                </motion.div>
                )}
            </div>
        </div>
    );
};

// Fixed: Removed currentStep references
export default SinglePageStudentRegistration;
