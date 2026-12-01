import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import Swal from 'sweetalert2';
import { useSession } from '../../contexts/SessionContext';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../utils/api';
import {
    showSuccess,
    showError,
    showConfirm,
    showLoading,
    closeLoading,
    handleApiError
} from '../../utils/sweetAlert';
import ApplicationPDFGenerator from '../forms/ApplicationPDFGenerator';
import StaffDocumentUploader from '../shared/StaffDocumentUploader';
import AdmissionTypeFilter from '../shared/AdmissionTypeFilter';
import ApplicationDetailsModal, { mergeUploadedDocument } from '../shared/ApplicationDetailsModal';
import PaymentManageModal from '../dashboard/components/PaymentManageModal';
import { APPLICATION_STATUS_OPTIONS, getApplicationStatusLabel } from '../../utils/applicationStatuses';
import { hasPower } from '../../utils/seniorPowers';

// Helper function to convert and compress image to under 50KB JPG
const compressImageToUnder50KB = async (photoUrl) => {
    let blob;
    let sizeKb;
    
    // Ensure relative paths point to the backend server
    let fullPhotoUrl = photoUrl;
    if (fullPhotoUrl && fullPhotoUrl.startsWith('/')) {
        const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
        fullPhotoUrl = `${baseUrl}${fullPhotoUrl}`;
    }

    try {
        const res = await fetch(fullPhotoUrl, { mode: 'cors' });
        blob = await res.blob();
        sizeKb = blob.size / 1024;
    } catch (e) {
        console.warn("Fetch failed, falling back to Canvas load", e);
    }

    if (blob && sizeKb < 50) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const base64Str = reader.result.split(',')[1];
                resolve({ blob, base64: base64Str });
            };
            reader.onerror = () => resolve(null); // Resolve null on error to skip gracefully
            reader.readAsDataURL(blob);
        });
    }

    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        
        let objectUrl = null;
        if (blob) {
            objectUrl = URL.createObjectURL(blob);
        }

        img.onload = () => {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            
            let quality = 0.95; 
            let maxDim = 800; 
            let width = img.naturalWidth;
            let height = img.naturalHeight;
            
            if (width > maxDim || height > maxDim) {
                const ratio = Math.min(maxDim / width, maxDim / height);
                width = Math.floor(width * ratio);
                height = Math.floor(height * ratio);
            }

            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            
            let minQuality = 0.1;
            let maxQuality = 1.0;
            let bestResult = null;
            let attempts = 0;
            
            const attemptCompression = () => {
                try {
                    attempts++;
                    canvas.width = width;
                    canvas.height = height;
                    ctx.fillStyle = "#FFFFFF";
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0, width, height);
                    
                    const dataUrl = canvas.toDataURL('image/jpeg', quality);
                    const base64Str = dataUrl.split(',')[1];
                    const currentSizeKb = (base64Str.length * 0.75) / 1024;
                    
                    if (currentSizeKb >= 40 && currentSizeKb <= 45) {
                        canvas.toBlob((b) => resolve({ blob: b, base64: base64Str }), 'image/jpeg', quality);
                        return;
                    }

                    if (currentSizeKb <= 45) {
                        if (!bestResult || currentSizeKb > bestResult.size) {
                            bestResult = { size: currentSizeKb, base64: base64Str, quality, width, height };
                        }
                    }

                    if (attempts > 12 || (width <= 150 && currentSizeKb <= 45)) {
                        if (bestResult) {
                            canvas.width = bestResult.width;
                            canvas.height = bestResult.height;
                            ctx.fillStyle = "#FFFFFF";
                            ctx.fillRect(0, 0, canvas.width, canvas.height);
                            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                            canvas.toBlob((b) => resolve({ blob: b, base64: bestResult.base64 }), 'image/jpeg', bestResult.quality);
                        } else {
                            canvas.toBlob((b) => resolve({ blob: b, base64: base64Str }), 'image/jpeg', quality);
                        }
                        return;
                    }

                    if (currentSizeKb > 45) {
                        maxQuality = quality;
                        quality = (minQuality + maxQuality) / 2;
                        
                        if (quality < 0.5) {
                            width = Math.floor(width * 0.85);
                            height = Math.floor(height * 0.85);
                            minQuality = 0.1;
                            maxQuality = 1.0;
                            quality = 0.8;
                        }
                    } else {
                        minQuality = quality;
                        quality = (minQuality + maxQuality) / 2;
                    }
                    
                    setTimeout(attemptCompression, 0);
                } catch (e) {
                    console.error("Canvas compression failed:", e);
                    resolve(null);
                }
            };
            
            attemptCompression();
        };
        img.onerror = (err) => {
            console.error("Canvas image load error", err);
            resolve(null);
        };
        img.src = objectUrl || fullPhotoUrl;
    });
};


// View all: rows are fetched in batches and drawn in steps, so hundreds of students stay responsive
const VIEW_ALL_BATCH_SIZE = 100;
const VIEW_ALL_RENDER_STEP = 60;

// pageSize/showListTypeFilter/title let dashboards reuse this table (e.g. Recent Students: last 5, Our/Direct/Both)
const StudentManagement = ({ initialFilter = 'all', listType: listTypeProp = 'main', agentId = null, staffId = null, pageSize = 20, showListTypeFilter = false, title = null, subtitle = null }) => {
    const { selectedSession, courseFilterParams, courseFilterKey } = useSession();
    const { user } = useAuth();
    const [students, setStudents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
    const [sortBy, setSortBy] = useState('latest');
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalItems, setTotalItems] = useState(0);
    const [itemsPerPage, setItemsPerPage] = useState(pageSize);
    const [listType, setListType] = useState(listTypeProp);
    useEffect(() => { setListType(listTypeProp); }, [listTypeProp]);
    const [selectedStudent, setSelectedStudent] = useState(null);
    const [showDetailsModal, setShowDetailsModal] = useState(false);
    const [showStatusModal, setShowStatusModal] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);
    const [showMigrateModal, setShowMigrateModal] = useState(false);
    const [migrateStudent, setMigrateStudent] = useState(null);
    const [migrateRole, setMigrateRole] = useState(''); // 'agent' | 'staff' | 'super_admin'
    const [migrateMembers, setMigrateMembers] = useState([]);
    const [migrateSelectedId, setMigrateSelectedId] = useState('');
    const [migrateLoading, setMigrateLoading] = useState(false);
    const [migrateBulkIds, setMigrateBulkIds] = useState([]); // For bulk migrate
    const [showApplicationPDF, setShowApplicationPDF] = useState(false);
    const [selectedStudentForPDF, setSelectedStudentForPDF] = useState(null);
    const [editData, setEditData] = useState({});
    const [photoPreview, setPhotoPreview] = useState(null);
    
    // Course Fee states
    const [editingCourseFee, setEditingCourseFee] = useState(false);
    const [courseFeeInput, setCourseFeeInput] = useState('');
    const [savingCourseFee, setSavingCourseFee] = useState(false);
    const [statusData, setStatusData] = useState({
        status: '',
        notes: '',
        rejectionReason: '',
        rejectionMessage: '',
        rejectionDetails: []
    });
    const [rejectionReasons, setRejectionReasons] = useState({});
    const [showRejectionForm, setShowRejectionForm] = useState(false);
    const [filters, setFilters] = useState({
        statuses: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'COMPLETE'],
        courses: ['Bachelor of Technology', 'Bachelor of Commerce', 'Bachelor of Arts', 'Bachelor of Science'],
        submitters: []
    });
    const [showDocumentSelectionModal, setShowDocumentSelectionModal] = useState(false);
    const [selectedDocumentsForGeneration, setSelectedDocumentsForGeneration] = useState([]);
    const [generationType, setGenerationType] = useState(null); // 'pdf' or 'zip'
    const [generating, setGenerating] = useState(false);
    const [selectedStudents, setSelectedStudents] = useState([]); // For bulk delete
    const [paymentStudent, setPaymentStudent] = useState(null); // Student whose payments modal is open
    const [viewAll, setViewAll] = useState(false); // Show every matching student instead of one page
    const [allProgress, setAllProgress] = useState(null); // { loaded, total } while view-all batches arrive
    const [visibleCount, setVisibleCount] = useState(VIEW_ALL_RENDER_STEP); // Rows drawn so far in view-all
    const fetchRunRef = useRef(0); // Ignores responses from a fetch that has since been replaced
    const moreRowsRef = useRef(null);
    const viewAllRowCache = useRef(new WeakMap()); // View all: unchanged rows reuse their element, so React skips them
    const [colleges, setColleges] = useState([]);
    const [loadingColleges, setLoadingColleges] = useState(false);
    
    // Filter state variables (matching ApplicationReview filters)
    const [filterStatus, setFilterStatus] = useState(initialFilter !== 'all' ? initialFilter : 'all');
    const [filterCourse, setFilterCourse] = useState('all');
    const [filterCategory, setFilterCategory] = useState('all');
    const [filterCollege, setFilterCollege] = useState('all');
    const [filterGender, setFilterGender] = useState('all');
    const [filterDistrict, setFilterDistrict] = useState('all');
    const [filterCity, setFilterCity] = useState('all');
    const [filterState, setFilterState] = useState('all');
    const [filterStream, setFilterStream] = useState('all');
    const [filterCampus, setFilterCampus] = useState('all');
    const [filterAdmissionType, setFilterAdmissionType] = useState('all');
    const [filterAcademicStatus, setFilterAcademicStatus] = useState('all');
    const [filterYearOfStudy, setFilterYearOfStudy] = useState('all');
    const [filterSubmitterRole, setFilterSubmitterRole] = useState(agentId || staffId || 'all');

    // Sync submitter role filter if agentId or staffId props change (e.g. from SuperAdmin Dashboard clicks)
    useEffect(() => {
        if (agentId) {
            setFilterSubmitterRole(agentId);
        } else if (staffId) {
            setFilterSubmitterRole(staffId);
        } else {
            setFilterSubmitterRole('all');
        }
    }, [agentId, staffId]);
    const prevFilterKeyRef = useRef(null);

    useEffect(() => {
        // Reset to page 1 when session changes (but not on initial mount)
        setCurrentPage(1);
    }, [selectedSession]);

    // Apply initial filter when component mounts or filter changes
    useEffect(() => {
        if (initialFilter) {
            console.log('🔍 StudentManagement: Applying initial filter:', initialFilter);
            // Map COMPLETED to APPROVED for filter (completed = approved)
            const filterToApply = initialFilter === 'COMPLETED' ? 'APPROVED' : initialFilter;
            setFilterStatus(filterToApply);
            // Trigger a reload if we have a session
            if (selectedSession && initialFilter !== 'all') {
                setTimeout(() => {
                    fetchStudents();
                }, 100);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialFilter]);

    // Fetch colleges
    const fetchColleges = async () => {
        try {
            setLoadingColleges(true);
            const response = await api.get('/api/colleges/public');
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
        if (!editData.courseDetails?.selectedCollege) {
            return [];
        }
        const selectedCollegeData = colleges.find(
            (college) => college._id === editData.courseDetails.selectedCollege
        );
        return selectedCollegeData?.courses || [];
    };

    // Get streams for selected course
    const getStreamsForCourse = () => {
        if (!editData.courseDetails?.selectedCourse) {
            return [];
        }
        const availableCourses = getCoursesForCollege();
        const selectedCourse = availableCourses.find(
            (course) => course.courseName === editData.courseDetails.selectedCourse
        );
        return (selectedCourse?.streams || []).map(s => typeof s === 'object' ? s.name : s).filter(Boolean);
    };

    // Get campuses for selected college
    const getCampusesForCollege = () => {
        if (!editData.courseDetails?.selectedCollege) {
            return [];
        }
        const selectedCollegeData = colleges.find(
            (college) => college._id === editData.courseDetails.selectedCollege
        );
        return selectedCollegeData?.campuses || [];
    };

    useEffect(() => {
        fetchColleges();
    }, []);

    // Search only triggers on button click or Enter key, not automatically

    useEffect(() => {
        if (!selectedSession) return;
        
        console.log('🔄 StudentManagement: Fetching students for session:', selectedSession);
        
        // Reset to page 1 only when a filter/sort/search actually changed since the last fetch.
        // (Comparing against defaults instead kept snapping back to page 1 whenever any filter was set.)
        const filterKey = JSON.stringify([
            debouncedSearchTerm, filterStatus, filterCourse, filterCategory,
            filterCollege, filterGender, filterDistrict, filterCity, filterState,
            filterStream, filterCampus, filterAdmissionType, filterAcademicStatus, filterYearOfStudy, filterSubmitterRole,
            selectedSession, courseFilterKey, sortBy, listType
        ]);
        const filtersChanged = prevFilterKeyRef.current !== null && prevFilterKeyRef.current !== filterKey;
        prevFilterKeyRef.current = filterKey;

        if (filtersChanged && currentPage !== 1) {
            setCurrentPage(1);
            return; // Will trigger another fetch when page resets
        }

        fetchStudents();
        fetchRejectionReasons();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        debouncedSearchTerm, filterStatus, filterCourse, filterCategory,
        filterCollege, filterGender, filterDistrict, filterCity, filterState,
        filterStream, filterCampus, filterAdmissionType, filterAcademicStatus, filterYearOfStudy, filterSubmitterRole, selectedSession,
        courseFilterKey, sortBy, listType, currentPage, viewAll
    ]);

    // View all: draw more rows as the bottom of the table comes into view
    useEffect(() => {
        const marker = moreRowsRef.current;
        if (!viewAll || !marker) return undefined;
        const observer = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) setVisibleCount((count) => count + VIEW_ALL_RENDER_STEP);
        });
        observer.observe(marker);
        return () => observer.disconnect();
    }, [viewAll, visibleCount, students.length]);

    const toggleViewAll = () => {
        setCurrentPage(1);
        setViewAll(!viewAll);
    };

    // Paid <-> Free conversion. Paid -> Free is refused by the server until every document free
    // admission needs is uploaded; the missing list is shown with uploaders in the student view.
    const [convertingAdmission, setConvertingAdmission] = useState(false);
    const [conversionMissingDocs, setConversionMissingDocs] = useState(null);
    useEffect(() => { setConversionMissingDocs(null); }, [selectedStudent?._id]);
    const handleConvertAdmissionType = async (admissionType) => {
        if (!selectedStudent) return;
        if (admissionType === 'paid') {
            const confirm = await Swal.fire({
                icon: 'question',
                title: 'Convert to Paid?',
                text: 'Course fees will be recalculated for paid admission.',
                showCancelButton: true,
                confirmButtonText: 'Convert'
            });
            if (!confirm.isConfirmed) return;
        }
        try {
            setConvertingAdmission(true);
            const response = await api.put(`/api/admin/students/${selectedStudent._id}/admission-type`, { admissionType });
            setConversionMissingDocs(null);
            setSelectedStudent(prev => ({
                ...prev,
                courseDetails: { ...prev.courseDetails, admissionType },
                financialStatus: response.data?.data?.financialStatus || prev.financialStatus
            }));
            fetchStudents();
            Swal.fire({ icon: 'success', title: 'Converted', text: response.data?.message, timer: 2000, showConfirmButton: false });
        } catch (error) {
            if (error.response?.data?.code === 'MISSING_DOCUMENTS') {
                setConversionMissingDocs(error.response.data.missing || []);
            } else {
                Swal.fire({ icon: 'error', title: 'Error', text: error.response?.data?.message || 'Failed to change admission type' });
            }
        } finally {
            setConvertingAdmission(false);
        }
    };

    const fetchRejectionReasons = async () => {
        try {
            const response = await api.get('/api/admin/students/rejection-reasons');
            if (response.data.success) {
                setRejectionReasons(response.data.data);
            }
        } catch (error) {
            console.error('Error fetching rejection reasons:', error);
        }
    };

    // Document selection and generation handlers
    const toggleDocumentSelection = (documentId) => {
        setSelectedDocumentsForGeneration(prev =>
            prev.includes(documentId)
                ? prev.filter(id => id !== documentId)
                : [...prev, documentId]
        );
    };

    const selectAllDocuments = () => {
        if (!selectedStudent || !selectedStudent.documents) return;
        const approvedDocs = selectedStudent.documents.filter(doc => doc.status === 'APPROVED');
        setSelectedDocumentsForGeneration(approvedDocs.map((doc, idx) => doc._id?.toString() || doc.documentType || `doc_${idx}`));
    };

    const clearDocumentSelection = () => {
        setSelectedDocumentsForGeneration([]);
    };

    const handleConfirmGeneration = async () => {
        if (!selectedStudent || selectedDocumentsForGeneration.length === 0) {
            showError('Please select at least one document');
            return;
        }

        try {
            setGenerating(true);
            const applicationId = selectedStudent.applicationId || selectedStudent._id;
            if (!applicationId) {
                showError('Application ID not found');
                return;
            }

            const endpoint = generationType === 'pdf'
                ? `/api/student-application/${applicationId}/combined-pdf`
                : `/api/student-application/${applicationId}/documents-zip`;

            // Make request with responseType blob to handle file download directly
            // Set extended timeout for PDF/ZIP generation (120 seconds)
            const response = await api.post(endpoint, {
                selectedDocuments: selectedDocumentsForGeneration
            }, {
                responseType: 'blob', // Important: tell axios to handle as blob
                timeout: 120000 // 120 seconds for file generation and Cloudinary upload
            });

            // Check if response is actually a blob (file) or JSON error
            if (response.data instanceof Blob) {
                const contentType = response.headers['content-type'] || '';

                // Check if it's application/json (meaning backend returned JSON as blob)
                if (contentType.includes('application/json')) {
                    // Backend returned JSON as blob - parse it
                    const text = await response.data.text();
                    const jsonData = JSON.parse(text);

                    if (jsonData.success && jsonData.data) {
                        // Cloudinary URL response
                        const { url, pdfUrl, zipUrl, fileName: responseFileName, storageType } = jsonData.data;
                        const fileUrl = url || pdfUrl || zipUrl;

                        if (fileUrl && storageType === 'cloudinary') {
                            // Cloudinary URL - download directly
                            console.log('☁️ Downloading from Cloudinary:', fileUrl);

                            try {
                                // Fetch the file from Cloudinary
                                const fileResponse = await fetch(fileUrl);

                                if (!fileResponse.ok) {
                                    throw new Error(`Download failed: ${fileResponse.status}`);
                                }

                                // Create blob and download
                                const blob = await fileResponse.blob();
                                const blobUrl = window.URL.createObjectURL(blob);
                                const link = document.createElement('a');
                                link.href = blobUrl;
                                link.download = responseFileName || `application_${selectedStudent?.applicationId || 'document'}_${generationType}.${generationType === 'pdf' ? 'pdf' : 'zip'}`;
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                                window.URL.revokeObjectURL(blobUrl);

                                showSuccess(`${generationType.toUpperCase()} generated and downloaded successfully!`);

                                setShowDocumentSelectionModal(false);
                                setSelectedDocumentsForGeneration([]);
                                setGenerationType(null);
                            } catch (downloadError) {
                                console.error('Download error:', downloadError);
                                showError('File generated but download failed. You can try accessing it directly.');
                                // Fallback: open in new tab
                                window.open(fileUrl, '_blank');
                            }
                        } else {
                            showError(`Unexpected response format: ${storageType}`);
                        }
                    } else if (jsonData.message) {
                        showError(jsonData.message);
                    } else {
                        showError(`Failed to generate ${generationType.toUpperCase()}. Please try again.`);
                    }
                } else {
                    // Actual file was returned - download it
                    const contentDisposition = response.headers['content-disposition'] || '';
                    const fileNameMatch = contentDisposition.match(/filename="?([^"]+)"?/);
                    const fileName = fileNameMatch
                        ? fileNameMatch[1]
                        : `application_${selectedStudent?.applicationId || 'document'}_${generationType}.${generationType === 'pdf' ? 'pdf' : 'zip'}`;

                    console.log(`📥 Downloading file: ${fileName}, size: ${response.data.size} bytes`);

                    // Create blob URL and download
                    const blobUrl = window.URL.createObjectURL(response.data);
                    const link = document.createElement('a');
                    link.href = blobUrl;
                    link.download = fileName;
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    window.URL.revokeObjectURL(blobUrl);

                    showSuccess(`${generationType.toUpperCase()} generated and downloaded successfully!`);

                    setShowDocumentSelectionModal(false);
                    setSelectedDocumentsForGeneration([]);
                    setGenerationType(null);
                }
            } else {
                // Response is not a blob (shouldn't happen with responseType: 'blob')
                showError(`Failed to generate ${generationType.toUpperCase()}. Unexpected response type.`);
            }
        } catch (error) {
            console.error(`Error generating ${generationType}:`, error);

            // Handle blob response errors - axios returns blob even for error responses
            if (error.response && error.response.data instanceof Blob) {
                try {
                    const text = await error.response.data.text();
                    const errorData = JSON.parse(text);
                    showError(errorData.message || `Failed to generate ${generationType.toUpperCase()}`);
                } catch (parseError) {
                    showError(`Failed to generate ${generationType.toUpperCase()}. Status: ${error.response.status}`);
                }
            } else {
                const errorMessage = error.response?.data?.message || error.message || `Failed to generate ${generationType.toUpperCase()}`;
                showError(errorMessage);
            }
        } finally {
            setGenerating(false);
        }
    };

    const formatDocumentLabel = (docType = '', fileName = '') => {
        const type = (docType || '').toString().toLowerCase();
        const name = (fileName || '').toString().toLowerCase();
        const source = `${type} ${name}`;

        const patterns = [
            { re: /(aadhar|aadhaar)/, label: 'Aadhar Card' },
            { re: /(passport).*photo|\bphoto\b/, label: 'Passport Photo' },
            { re: /(10th|tenth).*marksheet/, label: '10th Marksheet' },
            { re: /(12th|twelfth).*marksheet/, label: '12th Marksheet' },
            { re: /(marksheet|grade|result)/, label: 'Marksheet' },
            { re: /(transfer).*certificate|\btc\b/, label: 'Transfer Certificate' },
            { re: /(migration).*certificate/, label: 'Migration Certificate' },
            { re: /(character).*certificate/, label: 'Character Certificate' },
            { re: /(income).*certificate/, label: 'Income Certificate' },
            { re: /(caste).*certificate/, label: 'Caste Certificate' },
        ];

        for (const p of patterns) {
            if (p.re.test(source)) return p.label;
        }

        const fromType = docType ? docType.replace(/_/g, ' ').replace(/\s+/g, ' ').trim() : '';
        if (fromType && fromType !== 'pdf document') {
            return fromType.replace(/\b\w/g, c => c.toUpperCase());
        }

        return fileName || 'Uploaded Document';
    };

    // Handle immediate search (on button click or Enter key)
    const handleSearch = () => {
        setDebouncedSearchTerm(searchTerm);
        if (currentPage !== 1) {
            setCurrentPage(1);
        }
    };

    // Handle Enter key press in search input
    const handleSearchKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleSearch();
        }
    };

    const fetchStudents = async () => {
        const runId = ++fetchRunRef.current;
        try {
            setLoading(true);
            setAllProgress(null);
            showLoading('Loading students...');

            // Fetching real data from server

            // Session is REQUIRED - always include it
            if (!selectedSession) {
                console.error('❌ No session selected!');
                setStudents([]);
                setTotalItems(0);
                closeLoading();
                return;
            }

            // Map sortBy to backend sortBy and sortOrder
            let backendSortBy = 'createdAt';
            let backendSortOrder = 'desc';
            
            switch(sortBy) {
                case 'latest':
                    backendSortBy = 'createdAt';
                    backendSortOrder = 'desc';
                    break;
                case 'oldest':
                    backendSortBy = 'createdAt';
                    backendSortOrder = 'asc';
                    break;
                case 'name_asc':
                    backendSortBy = 'personalDetails.fullName';
                    backendSortOrder = 'asc';
                    break;
                case 'name_desc':
                    backendSortBy = 'personalDetails.fullName';
                    backendSortOrder = 'desc';
                    break;
                case 'course_asc':
                    backendSortBy = 'courseDetails.selectedCourse';
                    backendSortOrder = 'asc';
                    break;
                case 'course_desc':
                    backendSortBy = 'courseDetails.selectedCourse';
                    backendSortOrder = 'desc';
                    break;
                case 'status_asc':
                    backendSortBy = 'status';
                    backendSortOrder = 'asc';
                    break;
                case 'status_desc':
                    backendSortBy = 'status';
                    backendSortOrder = 'desc';
                    break;
                default:
                    backendSortBy = 'createdAt';
                    backendSortOrder = 'desc';
            }

            const params = new URLSearchParams({
                page: currentPage,
                limit: pageSize,
                session: selectedSession, // REQUIRED - always pass session
                sortBy: backendSortBy,
                sortOrder: backendSortOrder,
                ...(debouncedSearchTerm && { search: debouncedSearchTerm }),
                ...(filterStatus !== 'all' && { status: filterStatus }),
                ...(filterCourse !== 'all' && { course: filterCourse }),
                ...(filterCategory !== 'all' && { category: filterCategory }),
                ...(filterCollege !== 'all' && { college: filterCollege }),
                ...(filterGender !== 'all' && { gender: filterGender }),
                ...(filterDistrict !== 'all' && { district: filterDistrict }),
                ...(filterCity !== 'all' && { city: filterCity }),
                ...(filterState !== 'all' && { state: filterState }),
                ...(filterStream !== 'all' && { stream: filterStream }),
                ...(filterCampus !== 'all' && { campus: filterCampus }),
                ...(filterAdmissionType !== 'all' && { admissionType: filterAdmissionType }),
                ...(filterAcademicStatus !== 'all' && { academicStatus: filterAcademicStatus }),
                ...(filterYearOfStudy !== 'all' && { yearOfStudy: filterYearOfStudy }),
                ...(filterSubmitterRole !== 'all' && { submitterRole: filterSubmitterRole }),
                ...courseFilterParams,
                listType: listType, // Add listType to params
                                            });

            if (viewAll) {
                // The filter options from the normal page view stay in place; only rows are fetched here
                params.set('lite', '1');
                params.set('limit', VIEW_ALL_BATCH_SIZE);
                let loaded = [];
                let batch = 1;
                let batches = 1;
                setVisibleCount(VIEW_ALL_RENDER_STEP);
                do {
                    params.set('page', batch);
                    const batchResponse = await api.get(`/api/admin/students?${params}`);
                    if (runId !== fetchRunRef.current) return;
                    const { students: batchStudents = [], pagination = {} } = batchResponse.data.data || {};
                    loaded = loaded.concat(batchStudents);
                    batches = pagination.totalPages || 1;
                    setStudents(loaded);
                    setTotalPages(1);
                    setTotalItems(pagination.totalItems || loaded.length);
                    setAllProgress(batch < batches ? { loaded: loaded.length, total: pagination.totalItems || loaded.length } : null);
                    if (batch === 1) {
                        // The table is usable as soon as the first batch arrives; the rest fill in behind it
                        setLoading(false);
                        closeLoading();
                    }
                    batch += 1;
                } while (batch <= batches);
                return;
            }

            const response = await api.get(`/api/admin/students?${params}`);
            if (runId !== fetchRunRef.current) return;

            if (response.data.success) {
                let studentsData = response.data.data.students || [];

                // Backend is already sorting the data correctly, no need to re-sort
                setStudents(studentsData);
                const pagination = response.data.data.pagination || {};
                setTotalPages(pagination.totalPages || 1);
                setTotalItems(pagination.totalItems || 0);
                setItemsPerPage(pagination.itemsPerPage || pageSize);
                setFilters(response.data.data.filters || {
                    statuses: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'],
                    courses: [],
                    categories: [],
                    submitters: []
                });
            } else {
                throw new Error(response.data.message || 'Failed to fetch students');
            }

            closeLoading();
        } catch (error) {
            if (runId !== fetchRunRef.current) return;
            console.error('❌ Error fetching students:', error);
            console.error('❌ Error response:', error.response?.data);
            closeLoading();

            // Show error but don't fall back to mock data for real server
            showError('Failed to load students from server. Please check your connection and try again.');
            console.log('🔧 Server connection failed - check MongoDB and server status');

            // Keep empty state instead of mock data
            setStudents([]);
            setTotalPages(1);
            setTotalItems(0);
            setItemsPerPage(20);
            setAllProgress(null);

        } finally {
            if (runId === fetchRunRef.current) setLoading(false);
        }
    };

    const handleUpdateCourseFee = async (e) => {
        e.preventDefault();
        if (!courseFeeInput || isNaN(courseFeeInput)) {
            showError('Please enter a valid course fee amount');
            return;
        }

        try {
            setSavingCourseFee(true);
            const response = await api.put(`/api/admin/applications/${selectedStudent._id}/course-fee`, {
                courseFee: Number(courseFeeInput)
            });

            if (response.data.success) {
                showSuccess('Course fee updated successfully');
                setEditingCourseFee(false);
                setSelectedStudent(response.data.data);
                fetchStudents();
            }
        } catch (error) {
            console.error('Error updating course fee:', error);
            handleApiError(error, 'Failed to update course fee');
        } finally {
            setSavingCourseFee(false);
        }
    };

    const handleBankVerification = async (status, notes = '') => {
        try {
            showLoading(`Marking bank details as ${status.toLowerCase()}...`);
            // Assuming we update based on user ID directly, since we populated user inside StudentApplication
            // The route is PUT /api/admin/students/:id/bank-verification
            const targetId = selectedStudent.user?._id || selectedStudent.userId || selectedStudent._id;
            
            const response = await api.put(`/api/admin/students/${targetId}/bank-verification`, {
                status,
                notes
            });
            
            if (response.data.success) {
                // Update local state
                const updatedStudent = { ...selectedStudent };
                if (updatedStudent.user && updatedStudent.user.financialDetails) {
                    updatedStudent.user.financialDetails.verificationStatus = status;
                    updatedStudent.user.financialDetails.verificationNotes = notes;
                }
                setSelectedStudent(updatedStudent);
                
                // Also update in the list
                setStudents(students.map(s => {
                    if (s._id === selectedStudent._id && s.user && s.user.financialDetails) {
                        return {
                            ...s,
                            user: {
                                ...s.user,
                                financialDetails: {
                                    ...s.user.financialDetails,
                                    verificationStatus: status,
                                    verificationNotes: notes
                                }
                            }
                        };
                    }
                    return s;
                }));
                
                showSuccess(response.data.message || `Bank details ${status.toLowerCase()} successfully`);
            }
        } catch (error) {
            handleApiError(error, 'Failed to update bank verification status');
        } finally {
            // closeLoading is handled by sweetAlert on success/error
        }
    };

    const handleStatusUpdate = async () => {
        if (!statusData.status) {
            showError('Please select a status');
            return;
        }

        // If rejecting, check for required rejection fields
        if (statusData.status === 'REJECTED') {
            if (!statusData.rejectionReason) {
                showError('Please select a rejection reason');
                return;
            }
            if (!statusData.rejectionMessage) {
                showError('Please provide a rejection message');
                return;
            }
        }

        try {
            showLoading('Updating application status...');

            console.log('🔄 Updating status for student:', selectedStudent._id, 'to:', statusData.status);
            const response = await api.put(`/api/admin/students/${selectedStudent._id}/status`, statusData);
            console.log('✅ Update response:', response.data);

            setShowStatusModal(false);
            setStatusData({
                status: '',
                notes: '',
                rejectionReason: '',
                rejectionMessage: '',
                rejectionDetails: []
            });
            setShowRejectionForm(false);
            setSelectedStudent(null);
            closeLoading();
            showSuccess(`Application status updated to ${statusData.status}!`);

            fetchStudents(); // Refresh the list
        } catch (error) {
            console.error('❌ Error updating status:', error);
            console.error('❌ Error response:', error.response?.data);
            closeLoading();
            handleApiError(error);
        }
    };

    const addRejectionDetail = () => {
        setStatusData({
            ...statusData,
            rejectionDetails: [
                ...statusData.rejectionDetails,
                {
                    issue: '',
                    documentType: '',
                    actionRequired: '',
                    priority: 'High',
                    specificFeedback: ''
                }
            ]
        });
    };

    const removeRejectionDetail = (index) => {
        const newDetails = statusData.rejectionDetails.filter((_, i) => i !== index);
        setStatusData({
            ...statusData,
            rejectionDetails: newDetails
        });
    };

    const updateRejectionDetail = (index, field, value) => {
        const newDetails = [...statusData.rejectionDetails];
        newDetails[index] = { ...newDetails[index], [field]: value };
        setStatusData({
            ...statusData,
            rejectionDetails: newDetails
        });
    };

    const handleAcceptApplication = async (student) => {
        try {
            showLoading('Accepting application...');

            console.log('✅ Accepting application:', student._id);
            const response = await api.put(`/api/admin/students/${student._id}/status`, {
                status: 'APPROVED',
                notes: 'Application approved by admin'
            });

            console.log('✅ Accept response:', response.data);
            closeLoading();
            showSuccess(`${student.fullName}'s application has been approved!`);

            fetchStudents(); // Refresh the list
        } catch (error) {
            console.error('❌ Error accepting application:', error);
            closeLoading();
            handleApiError(error);
        }
    };

    const handleSubmitApplication = async (student) => {
        try {
            showLoading('Submitting application...');
            const response = await api.put(`/api/admin/students/${student._id}/status`, {
                status: 'SUBMITTED',
                notes: 'Application moved to Submitted by admin'
            });
            closeLoading();
            showSuccess(`${student.fullName}'s application has been moved to Submitted!`);
            fetchStudents();
        } catch (error) {
            console.error('❌ Error submitting application:', error);
            closeLoading();
            handleApiError(error);
        }
    };

    const handleCompleteApplication = async (student) => {
        try {
            showLoading('Marking application as complete...');
            const response = await api.put(`/api/admin/students/${student._id}/status`, {
                status: 'COMPLETE',
                notes: 'Application marked as complete by admin'
            });
            closeLoading();
            showSuccess(`${student.fullName}'s application has been marked as Complete!`);
            fetchStudents();
        } catch (error) {
            console.error('❌ Error completing application:', error);
            closeLoading();
            handleApiError(error);
        }
    };

    // Promote ACTIVE students to the next year / mark final-year students COMPLETED.
    // The backend only moves students not yet in the current session, so running it twice is harmless.
    const handleSessionRollover = async () => {
        try {
            showLoading('Checking students...');
            const statusRes = await api.get('/api/admin/students/session-rollover');
            closeLoading();
            const { currentSession, runs = [], preview = {} } = statusRes.data?.data || {};
            const lastRun = runs[0];
            const sessionLabel = `${currentSession}-${String(currentSession + 1).slice(-2)}`;
            const nextDate = preview.nextRollover
                ? new Date(`${preview.nextRollover}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
                : '1 March';
            const esc = (s) => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
            // Students on courses with no duration can never move up or complete: say so before 1 March
            const durationWarning = preview.activeNoDuration
                ? `<div style="text-align:left;margin-top:12px;padding:10px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:13px">`
                    + `<b>${preview.activeNoDuration} active student(s)</b> are on courses with no duration set, so the rollover cannot move them up. `
                    + `Set the duration (years) in Institute &amp; Course Management:<br/>`
                    + (preview.coursesNoDuration || []).slice(0, 6).map(c => `• ${esc(c.course)} (${c.students})`).join('<br/>')
                    + ((preview.coursesNoDuration || []).length > 6 ? `<br/>…and ${preview.coursesNoDuration.length - 6} more` : '')
                    + `</div>`
                : '';
            const lastRunLine = lastRun ? `<br/><small>Last run: ${new Date(lastRun.createdAt).toLocaleString('en-IN')} (${lastRun.status})</small>` : '';

            // Nothing due: explain instead of offering a run that would change nothing
            if (!preview.due) {
                await Swal.fire({
                    title: 'No rollover needed yet',
                    html: `All <b>${preview.activeStudents || 0}</b> active students are already in session <b>${sessionLabel}</b>.<br/>`
                        + `The next rollover runs automatically on <b>${nextDate}</b>.`
                        + (preview.dueNoDuration ? `<br/>${preview.dueNoDuration} student(s) are behind but their course has no duration set.` : '')
                        + (preview.dueStale ? `<br/>${preview.dueStale} student(s) have a registration date older than their course length; check them manually.` : '')
                        + durationWarning + lastRunLine,
                    icon: 'info',
                    confirmButtonText: 'OK',
                    confirmButtonColor: '#0E1A3D'
                });
                return;
            }

            const confirm = await Swal.fire({
                title: 'Run Session Rollover?',
                html: `Current session: <b>${sessionLabel}</b> (sessions start 1 March).<br/>`
                    + `<b>${preview.due}</b> active student(s) from earlier sessions will move up one year; final-year students are marked Completed. `
                    + 'Discontinued students are skipped.'
                    + durationWarning + lastRunLine,
                icon: 'question',
                showCancelButton: true,
                confirmButtonText: 'Run Rollover',
                confirmButtonColor: '#0E1A3D'
            });
            if (!confirm.isConfirmed) return;
            showLoading('Running session rollover...');
            const response = await api.post('/api/admin/students/session-rollover');
            closeLoading();
            if (response.data?.data?.skipped) {
                showSuccess(`No students needed to move up. The next rollover runs on ${nextDate}.`);
                return;
            }
            const c = response.data?.data?.counts || {};
            showSuccess(`Promoted: ${c.promoted || 0}, Completed: ${c.completed || 0}, Discontinued (skipped): ${c.skippedDiscontinued || 0}`
                + (c.skippedNoDuration ? `, No course duration set (skipped): ${c.skippedNoDuration}` : '')
                + (c.skippedStale ? `, Bad registration date (skipped): ${c.skippedStale}` : ''));
            fetchStudents();
        } catch (error) {
            closeLoading();
            handleApiError(error);
        }
    };

    const handleAcademicStatus = async (student, status) => {
        let reason = '';
        if (status === 'DISCONTINUED') {
            const result = await Swal.fire({
                title: `Discontinue ${student.fullName}?`,
                text: 'The record and payments are kept. Discontinued students are not promoted.',
                input: 'text',
                inputPlaceholder: 'Reason (optional)',
                showCancelButton: true,
                confirmButtonText: 'Discontinue',
                confirmButtonColor: '#dc2626'
            });
            if (!result.isConfirmed) return;
            reason = result.value || '';
        }
        try {
            showLoading('Updating academic status...');
            await api.put(`/api/admin/students/${student._id}/academic-status`, { status, reason });
            closeLoading();
            showSuccess(`${student.fullName} marked ${status === 'ACTIVE' ? 'Active' : 'Discontinued'}`);
            fetchStudents();
        } catch (error) {
            closeLoading();
            handleApiError(error);
        }
    };


    const handleEdit = async () => {
        if (editData.courseDetails?.admissionType === 'free' && ['General', 'OBC'].includes(editData.personalDetails?.category)
            && !editData.personalDetails?.pmKisanNumber && !editData.personalDetails?.cmKisanNumber) {
            showError('Enter either PM Kisan Number or CM Kisan Number for Free (Kisan) admission');
            return;
        }
        try {
            showLoading('Updating student...');

            // Structure the data properly for the backend - only fields from Universal Registration
            const updatePayload = {
                personalDetails: {
                    fullName: editData.personalDetails?.fullName,
                    fathersName: editData.personalDetails?.fathersName,
                    mothersName: editData.personalDetails?.mothersName,
                    dateOfBirth: editData.personalDetails?.dateOfBirth,
                    gender: editData.personalDetails?.gender,
                    aadharNumber: editData.personalDetails?.aadharNumber,
                    otrNumber: editData.personalDetails?.otrNumber || '',
                    apaarId: editData.personalDetails?.apaarId || '',
                    category: editData.personalDetails?.category,
                    pmKisanNumber: editData.personalDetails?.pmKisanNumber || '',
                    cmKisanNumber: editData.personalDetails?.cmKisanNumber || ''
                },
                contactDetails: {
                    email: editData.contactDetails?.email,
                    primaryPhone: editData.contactDetails?.primaryPhone,
                    whatsappNumber: editData.contactDetails?.whatsappNumber,
                    permanentAddress: {
                        street: editData.contactDetails?.permanentAddress?.street || '',
                        city: editData.contactDetails?.permanentAddress?.city || '',
                        district: editData.contactDetails?.permanentAddress?.district || '',
                        state: editData.contactDetails?.permanentAddress?.state || '',
                        pincode: editData.contactDetails?.permanentAddress?.pincode || '',
                        country: editData.contactDetails?.permanentAddress?.country || 'India'
                    }
                },
                courseDetails: {
                    selectedCollege: editData.courseDetails?.selectedCollege,
                    selectedCourse: editData.courseDetails?.selectedCourse,
                    customCourse: editData.courseDetails?.customCourse || '',
                    stream: editData.courseDetails?.stream || '',
                    campus: editData.courseDetails?.campus,
                    admissionType: editData.courseDetails?.admissionType || 'paid',
                    institutionName: colleges.find(c => c._id === editData.courseDetails?.selectedCollege)?.name || ''
                },
                guardianDetails: {
                    guardianName: editData.guardianDetails?.guardianName,
                    relationship: editData.guardianDetails?.relationship,
                    guardianPhone: editData.guardianDetails?.guardianPhone,
                    guardianEmail: editData.guardianDetails?.guardianEmail
                }
            };

            console.log('🔄 Updating student:', selectedStudent._id, 'with data:', updatePayload);
            const response = await api.put(`/api/admin/students/${selectedStudent._id}`, updatePayload);

            console.log('✅ Update response:', response.data);
            
            setShowEditModal(false);
            setEditData({});
            setSelectedStudent(null);
            closeLoading();
            showSuccess('Student updated successfully!');

            // Refresh the list to show updated data
            await fetchStudents();
        } catch (error) {
            console.error('❌ Error updating student:', error);
            console.error('❌ Error response:', error.response?.data);
            closeLoading();
            
            // Show actual error message
            const errorMessage = error.response?.data?.message || error.message || 'Failed to update student';
            showError(errorMessage);
        }
    };

    // Selection survives page changes and searches, so remember every student loaded so far
    const loadedStudentsRef = useRef(new Map());
    students.forEach(student => loadedStudentsRef.current.set(student._id, student));
    const getStudentsByIds = (ids) => ids.map(id => loadedStudentsRef.current.get(id)).filter(Boolean);

    const selectedIdSet = new Set(selectedStudents);

    useEffect(() => { setSelectedStudents([]); }, [selectedSession, listType]);

    // Bulk delete handlers (Super Admin only)
    const handleSelectAll = (checked) => {
        if (checked) {
            setSelectedStudents([...new Set([...selectedStudents, ...students.map(student => student._id)])]);
        } else {
            setSelectedStudents([]);
        }
    };

    const handleSelectStudent = (studentId, checked) => {
        if (checked) {
            setSelectedStudents([...selectedStudents, studentId]);
        } else {
            setSelectedStudents(selectedStudents.filter(id => id !== studentId));
        }
    };

    const handleBulkDelete = async () => {
        if (selectedStudents.length === 0) {
            showError('Please select at least one student to delete');
            return;
        }

        const confirmed = await showConfirm(
            'Delete Students',
            `Are you sure you want to delete ${selectedStudents.length} student${selectedStudents.length > 1 ? 's' : ''}? This action cannot be undone.`,
            'warning'
        );

        if (!confirmed || !confirmed.isConfirmed) return;

        try {
            showLoading('Deleting...', `Deleting ${selectedStudents.length} student${selectedStudents.length > 1 ? 's' : ''}...`);

            // Ensure all IDs are strings
            const studentIds = selectedStudents.map(id => String(id));

            const response = await api.delete('/api/admin/students/bulk', {
                data: { studentIds: studentIds }
            });

            if (response.data.success) {
                closeLoading();
                const message = response.data.invalidIds && response.data.invalidIds.length > 0
                    ? `Deleted ${response.data.deletedCount} student(s). ${response.data.invalidIds.length} invalid ID(s) were skipped.`
                    : `Successfully deleted ${response.data.deletedCount} student${response.data.deletedCount > 1 ? 's' : ''}!`;
                showSuccess(message);
                setSelectedStudents([]);
                fetchStudents(); // Refresh the list
            }
        } catch (error) {
            closeLoading();
            console.error('Error bulk deleting students:', error);
            const errorMessage = error.response?.data?.message || error.message || 'Failed to delete students';
            showError(errorMessage);
        }
    };

    // Bulk status: only UNDER_REVIEW -> APPROVED and APPROVED -> COMPLETE, all selected rows in the same status
    const BULK_STATUS_TARGET = { UNDER_REVIEW: 'APPROVED', APPROVED: 'COMPLETE' };
    const selectedStatuses = [...new Set(getStudentsByIds(selectedStudents).map(s => s.status))];
    const bulkStatusTarget = selectedStatuses.length === 1 ? BULK_STATUS_TARGET[selectedStatuses[0]] : null;
    const bulkStatusLabel = (status) => (status === 'COMPLETE' ? 'COMPLETED' : status.replace('_', ' '));
    const bulkStatusBlockedMessage = selectedStatuses.length > 1
        ? `MIXED STATUSES SELECTED (${selectedStatuses.map(bulkStatusLabel).join(', ')}). SELECT ONLY UNDER REVIEW OR ONLY APPROVED ROWS TO CHANGE STATUS.`
        : 'STATUS CAN BE CHANGED IN BULK ONLY FOR UNDER REVIEW OR APPROVED ROWS.';

    const handleBulkStatus = async () => {
        if (!bulkStatusTarget) return;
        const count = selectedStudents.length;
        const confirmed = await showConfirm(
            'Change Status',
            `Move ${count} selected application${count > 1 ? 's' : ''} to ${bulkStatusLabel(bulkStatusTarget)}?`
        );
        if (!confirmed || !confirmed.isConfirmed) return;

        try {
            showLoading('Updating...', `Updating ${count} application${count > 1 ? 's' : ''}...`);
            const response = await api.post('/api/admin/students/bulk-status', {
                ids: selectedStudents.map(id => String(id)),
                status: bulkStatusTarget
            });
            closeLoading();
            const skippedReasons = (response.data.data?.results || []).filter(r => r.result === 'skipped')
                .map(r => `${r.applicationId || r.id}: ${r.reason}`);
            showSuccess(response.data.message, skippedReasons.join('; '));
            setSelectedStudents([]);
            fetchStudents();
        } catch (error) {
            closeLoading();
            handleApiError(error);
        }
    };

    // Export to Excel (CSV format that Excel can open) - Complete Data Export
    const handleExportToExcel = async () => {
        try {
            // Session is REQUIRED - always include it
            if (!selectedSession) {
                showError('No session selected');
                return;
            }

            let allStudents = [];

            // If students are selected, export only selected ones
            if (selectedStudents.length > 0) {
                showLoading('Preparing export...', `Exporting ${selectedStudents.length} selected student(s)...`);
                
                allStudents = getStudentsByIds(selectedStudents);
                closeLoading();
                
                if (allStudents.length === 0) {
                    showError('No selected students found on current page. Please select students and try again.');
                    return;
                }
                
                if (allStudents.length !== selectedStudents.length) {
                    showError(`Only ${allStudents.length} of ${selectedStudents.length} selected students found on current page. Exporting available students.`);
                }
            } else {
                // No selection - export all filtered students (fetch all pages)
                showLoading('Preparing export...', 'Fetching all filtered student data...');

                allStudents = [];
                let currentPage = 1;
                const pageSize = 1000; // Fetch 1000 records per page
                let hasMore = true;

                // Build base params with all current filters
                const baseParams = {
                    limit: pageSize,
                    session: selectedSession, // REQUIRED - always pass session
                    sortBy: 'createdAt',
                    sortOrder: 'desc', // Newer students on top
                    ...(debouncedSearchTerm && { search: debouncedSearchTerm }),
                    ...(filterStatus !== 'all' && { status: filterStatus }),
                    ...(filterCourse !== 'all' && { course: filterCourse }),
                    ...(filterCategory !== 'all' && { category: filterCategory }),
                    ...(filterCollege !== 'all' && { college: filterCollege }),
                    ...(filterGender !== 'all' && { gender: filterGender }),
                    ...(filterDistrict !== 'all' && { district: filterDistrict }),
                    ...(filterCity !== 'all' && { city: filterCity }),
                    ...(filterState !== 'all' && { state: filterState }),
                    ...(filterStream !== 'all' && { stream: filterStream }),
                    ...(filterCampus !== 'all' && { campus: filterCampus }),
                    ...(filterAdmissionType !== 'all' && { admissionType: filterAdmissionType }),
                    ...(filterAcademicStatus !== 'all' && { academicStatus: filterAcademicStatus }),
                    ...(filterYearOfStudy !== 'all' && { yearOfStudy: filterYearOfStudy }),
                    ...(filterSubmitterRole !== 'all' && { submitterRole: filterSubmitterRole }),
                    ...courseFilterParams
                };

                // Fetch all pages until no more data
                while (hasMore) {
                    const params = new URLSearchParams({
                        ...baseParams,
                        page: currentPage.toString()
                    });

                    const response = await api.get(`/api/admin/students?${params}`);
                    
                    if (response.data.success && response.data.data.students) {
                        const pageStudents = response.data.data.students || [];
                        if (pageStudents.length > 0) {
                            allStudents = [...allStudents, ...pageStudents];
                            currentPage++;
                            
                            // Update loading message to show progress
                            showLoading('Preparing export...', `Fetched ${allStudents.length} students so far...`);
                            
                            // Check if there are more pages
                            const totalPages = response.data.data.pagination?.totalPages || 1;
                            hasMore = currentPage <= totalPages;
                        } else {
                            hasMore = false;
                        }
                    } else {
                        hasMore = false;
                    }
                }

                closeLoading();
            }

            if (allStudents.length === 0) {
                showError('No students to export');
                return;
            }

            // Sort by fullName A to Z (alphabetical) for export consistency
            allStudents = [...allStudents].sort((a, b) => {
                const nameA = (a.fullName || '').toLowerCase().trim();
                const nameB = (b.fullName || '').toLowerCase().trim();
                if (nameA < nameB) return -1;
                if (nameA > nameB) return 1;
                return 0; // Ascending (A to Z)
            });

            // Helper function to escape CSV values
            const escapeCSV = (value) => {
                if (value === null || value === undefined || value === '') return 'N/A';
                const str = String(value);
                // Replace quotes with double quotes and wrap in quotes if contains comma, quote, or newline
                if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
                    return `"${str.replace(/"/g, '""')}"`;
                }
                return str;
            };

            // Helper function to format URLs for Excel (ensures they're clickable)
            // Excel automatically converts URLs starting with http:// or https:// to hyperlinks
            const formatAsLink = (url) => {
                if (!url || url === 'N/A') return 'N/A';
                const urlStr = String(url).trim();

                // If it's a valid URL, return it without escaping (Excel will make it clickable)
                if (urlStr.startsWith('http://') || urlStr.startsWith('https://')) {
                    // Don't escape URLs - Excel needs them as plain text to recognize as links
                    // Only escape if URL contains commas or quotes (which is rare for URLs)
                    if (urlStr.includes(',') || urlStr.includes('"')) {
                        return `"${urlStr.replace(/"/g, '""')}"`;
                    }
                    return urlStr;
                }

                // For non-URL values, escape normally
                return escapeCSV(urlStr);
            };

            // Helper function to format numeric fields as text (prevents Excel scientific notation)
            const formatAsText = (value) => {
                if (value === null || value === undefined || value === '') return 'N/A';
                const str = String(value).trim();
                // Add a non-breaking space at the start (invisible but forces text format)
                // This prevents Excel from converting to scientific notation
                // The space is invisible in Excel but ensures the number displays correctly
                return `"${'\u00A0'}${str}"`;
            };

            // Helper function to format date
            const formatDate = (date) => {
                if (!date) return 'N/A';
                try {
                    const d = new Date(date);
                    return d.toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric'
                    });
                } catch {
                    return String(date);
                }
            };

            // Helper function to format datetime
            const formatDateTime = (date) => {
                if (!date) return 'N/A';
                try {
                    const d = new Date(date);
                    return d.toLocaleString('en-GB', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                    });
                } catch {
                    return String(date);
                }
            };

            // Collect all unique document types from all students to create dynamic columns
            const allDocumentTypes = new Set();
            allStudents.forEach(student => {
                if (student.documents && student.documents.length > 0) {
                    student.documents.forEach(doc => {
                        const docType = doc.documentType || doc.fileName || 'Other';
                        allDocumentTypes.add(docType);
                    });
                }
            });

            // Sort document types for consistent column order
            const sortedDocTypes = Array.from(allDocumentTypes).sort();

            // Essential headers with necessary details and separate document link columns
            const headers = [
                'S.No',
                'Application ID',
                'Status',
                'Current Stage',
                // Personal Details
                'Full Name',
                "Father's Name",
                "Mother's Name",
                'Date of Birth',
                'Gender',
                'Aadhar Number',
                'OTR Number',
                'APAAR ID',
                'Category/Status',
                // Contact Details
                'Email',
                'Phone Number',
                'WhatsApp Number',
                'Address',
                'City',
                'State',
                'Pincode',
                // Course Details
                'College',
                'Course',
                'Stream',
                'Academic Year',
                'Semester',
                // Additional Info
                'Referral Code',
                'Created Date',
                // Document Links - separate column for each document type
                ...sortedDocTypes.map(docType => `Document: ${docType}`)
            ];

            const csvRows = [headers.join(',')];

            allStudents.forEach((student, index) => {
                // Format address (combine street, city, state, pincode)
                const address = [
                    student.contactDetails?.permanentAddress?.street,
                    student.contactDetails?.permanentAddress?.city,
                    student.contactDetails?.permanentAddress?.state,
                    student.contactDetails?.permanentAddress?.pincode
                ].filter(Boolean).join(', ');

                // Create a map of document types to their file paths
                const documentMap = {};
                if (student.documents && student.documents.length > 0) {
                    student.documents.forEach(doc => {
                        const docType = doc.documentType || doc.fileName || 'Other';
                        const docLink = doc.filePath || '';

                        if (docLink) {
                            // If multiple documents of same type, combine them with line break (Excel supports this)
                            if (documentMap[docType]) {
                                documentMap[docType] += '\n' + docLink;
                            } else {
                                documentMap[docType] = docLink;
                            }
                        }
                    });
                }

                // Get college name if available - handle both ObjectId and populated object
                let collegeName = 'N/A';
                if (student.courseDetails?.selectedCollege) {
                    if (typeof student.courseDetails.selectedCollege === 'string') {
                        // It's an ObjectId string - we can't resolve it here, use institutionName as fallback
                        collegeName = student.courseDetails?.institutionName || 'N/A';
                    } else if (typeof student.courseDetails.selectedCollege === 'object') {
                        // It's a populated object
                        collegeName = student.courseDetails.selectedCollege.name ||
                            student.courseDetails.selectedCollege.code ||
                            'N/A';
                    }
                } else {
                    collegeName = student.courseDetails?.institutionName || 'N/A';
                }

                const row = [
                    index + 1,
                    escapeCSV(student.applicationId),
                    escapeCSV(student.status),
                    escapeCSV(student.currentStage),
                    // Personal Details
                    escapeCSV(student.personalDetails?.fullName),
                    escapeCSV(student.personalDetails?.fathersName),
                    escapeCSV(student.personalDetails?.mothersName),
                    formatDate(student.personalDetails?.dateOfBirth),
                    escapeCSV(student.personalDetails?.gender),
                    formatAsText(student.personalDetails?.aadharNumber),
                    formatAsText(student.personalDetails?.otrNumber || 'Not Available'),
                    formatAsText(student.personalDetails?.apaarId || 'Not Available'),
                    escapeCSV(student.personalDetails?.status || student.personalDetails?.category),
                    // Contact Details
                    escapeCSV(student.contactDetails?.email),
                    formatAsText(student.contactDetails?.primaryPhone),
                    formatAsText(student.contactDetails?.whatsappNumber),
                    escapeCSV(address),
                    escapeCSV(student.contactDetails?.permanentAddress?.city),
                    escapeCSV(student.contactDetails?.permanentAddress?.state),
                    formatAsText(student.contactDetails?.permanentAddress?.pincode),
                    // Course Details
                    escapeCSV(collegeName),
                    escapeCSV(student.courseDetails?.selectedCourse || student.courseDetails?.courseName),
                    escapeCSV(student.courseDetails?.stream),
                    escapeCSV(student.courseDetails?.academicYear),
                    escapeCSV(student.courseDetails?.semester),
                    // Additional Info
                    escapeCSV(student.referralCode || student.referralInfo?.referralCode),
                    formatDate(student.createdAt),
                    // Document Links - one column per document type (formatted as clickable links)
                    ...sortedDocTypes.map(docType => {
                        const link = documentMap[docType] || 'N/A';
                        return formatAsLink(link);
                    })
                ];
                csvRows.push(row.join(','));
            });

            // Create blob and download
            const csvContent = csvRows.join('\n');
            const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' }); // BOM for Excel UTF-8
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            const sessionName = selectedSession || 'all';
            const timestamp = new Date().toISOString().split('T')[0];
            link.download = `students_export_${sessionName}_${timestamp}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);

            const exportMessage = selectedStudents.length > 0 
                ? `Exported ${allStudents.length} selected student(s) to Excel file!`
                : `Exported ${allStudents.length} student(s) to Excel file with essential details and document links!`;
            showSuccess(exportMessage);
        } catch (error) {
            console.error('Error exporting to Excel:', error);
            showError('Failed to export data to Excel');
        }
    };


    const getStatusColor = (status) => {
        switch (status) {
            case 'APPROVED': return 'bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400';
            case 'SUBMITTED': return 'bg-blue-100 text-blue-800 dark:bg-blue-900/20 dark:text-[#60A5FA]';
            case 'UNDER_REVIEW': return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-400';
            case 'REJECTED': return 'bg-red-100 text-red-800 dark:bg-red-900/20 dark:text-red-400';
            case 'DRAFT': return 'bg-gray-100 text-gray-800 dark:bg-[#0A1430]/20 dark:text-gray-300';
            case 'COMPLETE': return 'bg-[#D0E9FB] text-purple-800 dark:bg-[#122048]/20 dark:text-[#BEC6F5]';
            default: return 'bg-gray-100 text-gray-800 dark:bg-[#0A1430]/20 dark:text-gray-300';
        }
    };

    const getCategoryColor = (category) => {
        switch (category) {
            case 'A': return 'bg-blue-100 text-blue-800 dark:bg-blue-900/20 dark:text-[#60A5FA]';
            case 'B1': return 'bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400';
            case 'B2': return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-400';
            case 'B3': return 'bg-orange-100 text-orange-800 dark:bg-orange-900/20 dark:text-orange-400';
            case 'B4': return 'bg-[#D0E9FB] text-purple-800 dark:bg-[#122048]/20 dark:text-[#BEC6F5]';
            case 'C1': return 'bg-pink-100 text-pink-800 dark:bg-pink-900/20 dark:text-pink-400';
            case 'C2': return 'bg-indigo-100 text-indigo-800 dark:bg-[#122048]/20 dark:text-[#BEC6F5]';
            case 'C3': return 'bg-teal-100 text-teal-800 dark:bg-teal-900/20 dark:text-teal-400';
            default: return 'bg-gray-100 text-gray-800 dark:bg-[#0A1430]/20 dark:text-gray-300';
        }
    };

    // Opens the Edit modal for a student (called from the shared View Application modal)
    const openEditModal = async (student) => {
        try {
            setSelectedStudent(student);
        
            // Helper function to format date for input field
            const formatDateForInput = (dateValue) => {
                if (!dateValue) return '';
                try {
                    const date = new Date(dateValue);
                    if (isNaN(date.getTime())) return '';
                    return date.toISOString().split('T')[0];
                } catch (e) {
                    return '';
                }
            };
        
            // Helper to get campus ID
            const getCampusId = (campus) => {
                if (!campus) return '';
                if (typeof campus === 'string') {
                    // Check if it's already an ID or needs to be found
                    return campus;
                }
                if (typeof campus === 'object' && campus._id) {
                    return campus._id.toString();
                }
                return '';
            };
        
            // Ensure colleges are loaded before setting edit data
            let loadedColleges = colleges;
            if (loadedColleges.length === 0) {
                await fetchColleges();
                // Re-fetch colleges from state after loading
                // We need to wait a bit for state to update
                await new Promise(resolve => setTimeout(resolve, 100));
                // Fetch again to get updated colleges
                const response = await api.get('/api/colleges/public');
                if (response.data.success) {
                    loadedColleges = response.data.data || [];
                }
            }
        
            // Find college ID from existing data
            const findCollegeId = () => {
                // If selectedCollege is already an ID (string)
                if (student.courseDetails?.selectedCollege && typeof student.courseDetails.selectedCollege === 'string') {
                    return student.courseDetails.selectedCollege;
                }
                // If selectedCollege is an object with _id
                if (student.courseDetails?.selectedCollege && typeof student.courseDetails.selectedCollege === 'object' && student.courseDetails.selectedCollege._id) {
                    return student.courseDetails.selectedCollege._id.toString();
                }
                // Try to find by institutionName
                if (student.courseDetails?.institutionName && loadedColleges.length > 0) {
                    const foundCollege = loadedColleges.find(c => 
                        c.name === student.courseDetails.institutionName || 
                        c.name?.toLowerCase() === student.courseDetails.institutionName?.toLowerCase()
                    );
                    if (foundCollege) return foundCollege._id.toString();
                }
                return '';
            };
        
            const initialEditData = {
                personalDetails: {
                    fullName: student.personalDetails?.fullName || student.fullName || '',
                    fathersName: student.personalDetails?.fathersName || '',
                    mothersName: student.personalDetails?.mothersName || '',
                    dateOfBirth: formatDateForInput(student.personalDetails?.dateOfBirth) || '',
                    gender: student.personalDetails?.gender || '',
                    aadharNumber: student.personalDetails?.aadharNumber || student.aadharNumber || '',
                    otrNumber: student.personalDetails?.otrNumber || '',
                    apaarId: student.personalDetails?.apaarId || '',
                    category: student.personalDetails?.category || '',
                    pmKisanNumber: student.personalDetails?.pmKisanNumber || '',
                    cmKisanNumber: student.personalDetails?.cmKisanNumber || ''
                },
                contactDetails: {
                    email: student.contactDetails?.email || student.email || '',
                    primaryPhone: student.contactDetails?.primaryPhone || student.phone || '',
                    whatsappNumber: student.contactDetails?.whatsappNumber || '',
                    permanentAddress: {
                        street: student.contactDetails?.permanentAddress?.street || student.contactDetails?.address || '',
                        city: student.contactDetails?.permanentAddress?.city || student.contactDetails?.city || '',
                        district: student.contactDetails?.permanentAddress?.district || '',
                        state: student.contactDetails?.permanentAddress?.state || '',
                        pincode: student.contactDetails?.permanentAddress?.pincode || '',
                        country: student.contactDetails?.permanentAddress?.country || 'India'
                    }
                },
                courseDetails: {
                    selectedCollege: findCollegeId(),
                    institutionName: student.courseDetails?.institutionName || (typeof student.courseDetails?.selectedCollege === 'object' && student.courseDetails.selectedCollege !== null ? student.courseDetails.selectedCollege?.name || student.courseDetails.selectedCollege?.code || '' : '') || '',
                    selectedCourse: student.courseDetails?.selectedCourse || student.courseDetails?.courseName || '',
                    customCourse: student.courseDetails?.customCourse || '',
                    stream: student.courseDetails?.stream || '',
                    campus: getCampusId(student.courseDetails?.campus) || '',
                    admissionType: student.courseDetails?.admissionType === 'free' ? 'free' : 'paid'
                },
                guardianDetails: {
                    guardianName: student.guardianDetails?.guardianName || '',
                    relationship: student.guardianDetails?.relationship || '',
                    guardianPhone: student.guardianDetails?.guardianPhone || '',
                    guardianEmail: student.guardianDetails?.guardianEmail || ''
                }
            };
        
            console.log('📝 Initializing edit data for student:', student._id);
            console.log('📝 Student data:', student);
            console.log('📝 Colleges loaded:', loadedColleges.length);
            console.log('📝 Edit data to be set:', initialEditData);
        
            setEditData(initialEditData);
            setShowEditModal(true);
        } catch (editErr) {
            console.error('❌ Error preparing edit data:', editErr);
        }
    };

    const formatDate = (dateString) => {
        if (!dateString) return 'N/A';
        return new Date(dateString).toLocaleDateString('en-IN', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    };

    const handleDownloadAllPhotos = async () => {
        try {
            Swal.fire({
                title: 'Preparing Download',
                html: 'Fetching all students matching current filters...',
                allowOutsideClick: false,
                didOpen: () => {
                    Swal.showLoading();
                }
            });

            const baseParams = {
                limit: '50',
                search: debouncedSearchTerm,
                status: filterStatus,
                session: selectedSession, // REQUIRED
                listType: listType, // REQUIRED
                ...(filterCourse !== 'all' && { course: filterCourse }),
                ...(filterCategory !== 'all' && { category: filterCategory }),
                ...(filterCollege !== 'all' && { college: filterCollege }),
                ...(filterGender !== 'all' && { gender: filterGender }),
                ...(filterDistrict !== 'all' && { district: filterDistrict }),
                ...(filterCity !== 'all' && { city: filterCity }),
                ...(filterState !== 'all' && { state: filterState }),
                ...(filterStream !== 'all' && { stream: filterStream }),
                ...(filterCampus !== 'all' && { campus: filterCampus }),
                ...(filterAdmissionType !== 'all' && { admissionType: filterAdmissionType }),
                ...(filterAcademicStatus !== 'all' && { academicStatus: filterAcademicStatus }),
                ...(filterYearOfStudy !== 'all' && { yearOfStudy: filterYearOfStudy }),
                ...(filterSubmitterRole !== 'all' && { submitterRole: filterSubmitterRole }),
                ...courseFilterParams
            };

            let allStudents = [];
            let currentPage = 1;
            let hasMore = true;

            while (hasMore) {
                const params = new URLSearchParams({
                    ...baseParams,
                    page: currentPage.toString()
                });

                const response = await api.get(`/api/admin/students?${params}`);
                
                if (response.data.success && response.data.data.students) {
                    const pageStudents = response.data.data.students || [];
                    if (pageStudents.length > 0) {
                        allStudents = [...allStudents, ...pageStudents];
                        currentPage++;
                        
                        Swal.update({
                            html: `Fetched ${allStudents.length} students...`
                        });
                        
                        const totalPages = response.data.data.pagination?.totalPages || 1;
                        hasMore = currentPage <= totalPages;
                    } else {
                        hasMore = false;
                    }
                } else {
                    hasMore = false;
                }
            }

            if (allStudents.length === 0) {
                Swal.fire('No Students', 'No students found for current filters.', 'info');
                return;
            }

            Swal.update({
                title: 'Downloading Photos',
                html: `Processing photos for ${allStudents.length} students. This may take a while...<br><br><b>0</b> / ${allStudents.length} processed`
            });

            const jszipModule = await import('jszip');
            const JSZip = jszipModule.default || jszipModule;
            const zip = new JSZip();
            let hasPhotos = false;
            let processed = 0;

            for (const student of allStudents) {
                let photoUrl = null;
                if (Array.isArray(student.documents)) {
                    const doc = student.documents.find(d => d.documentType === 'passport_photo' || d.type === 'passport_photo');
                    photoUrl = doc?.downloadUrl || doc?.url || doc?.filePath;
                } else {
                    photoUrl = student.documents?.passport_photo?.downloadUrl || student.documents?.passport_photo?.url || student.documents?.passport_photo?.filePath;
                }

                if (photoUrl) {
                    const compressed = await compressImageToUnder50KB(photoUrl);
                    if (compressed && compressed.base64) {
                        const base64 = compressed.base64;
                        const aadharNumber = student.personalDetails?.aadharNumber || student.applicationId || 'unknown_aadhar';
                        zip.file(`${aadharNumber}.jpg`, base64, {base64: true});
                        hasPhotos = true;
                    }
                }
                
                processed++;
                if (processed % 5 === 0 || processed === allStudents.length) {
                    Swal.update({
                        html: `Processing photos for ${allStudents.length} students. This may take a while...<br><br><b>${processed}</b> / ${allStudents.length} processed`
                    });
                }
            }
            
            if (!hasPhotos) {
                Swal.fire('No Photos', 'None of the filtered students have a passport photo.', 'info');
                return;
            }

            Swal.update({
                title: 'Generating ZIP',
                html: 'Packaging photos into a ZIP file...'
            });

            const content = await zip.generateAsync({type: 'blob'});
            const blobUrl = URL.createObjectURL(content);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = `all_student_photos_${new Date().getTime()}.zip`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(blobUrl);

            Swal.fire('Success', 'All photos have been downloaded successfully!', 'success');

        } catch (error) {
            console.error('Error downloading all photos:', error);
            Swal.fire({
                title: 'Error', 
                text: error.message || 'Failed to download all photos', 
                icon: 'error'
            });
        }
    };

    const handleBulkDownloadPhotos = async () => {
        if (selectedStudents.length === 0) return;
        
        const studentsToDownload = getStudentsByIds(selectedStudents);
        
        Swal.fire({
            title: 'Preparing Photos...',
            html: 'Downloading and converting photos to JPG...',
            allowOutsideClick: false,
            didOpen: () => {
                Swal.showLoading();
            }
        });

        try {
            const jszipModule = await import('jszip');
            const JSZip = jszipModule.default || jszipModule;
            const zip = new JSZip();
            let hasPhotos = false;

            for (const student of studentsToDownload) {
                let photoUrl = null;
                if (Array.isArray(student.documents)) {
                    const doc = student.documents.find(d => d.documentType === 'passport_photo' || d.type === 'passport_photo');
                    photoUrl = doc?.downloadUrl || doc?.url || doc?.filePath;
                } else {
                    photoUrl = student.documents?.passport_photo?.downloadUrl || student.documents?.passport_photo?.url || student.documents?.passport_photo?.filePath;
                }

                if (photoUrl) {
                    const compressed = await compressImageToUnder50KB(photoUrl);
                    if (compressed && compressed.base64) {
                        const base64 = compressed.base64;
                        const aadharNumber = student.personalDetails?.aadharNumber || student.applicationId || 'unknown_aadhar';
                        zip.file(`${aadharNumber}.jpg`, base64, {base64: true});
                        hasPhotos = true;
                    }
                }
            }
            
            if (!hasPhotos) {
                Swal.fire('No Photos', 'None of the selected students have a passport photo.', 'info');
                return;
            }

            const content = await zip.generateAsync({type: 'blob'});
            const blobUrl = URL.createObjectURL(content);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = `student_photos_${new Date().getTime()}.zip`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
            
            Swal.fire('Success!', 'Photos downloaded successfully.', 'success');
        } catch (error) {
            console.error('Error creating zip:', error);
            Swal.fire('Error', 'Failed to generate photos zip file.', 'error');
        }
    };

    if (loading) {
        return (
            <div className="bg-white dark:bg-[#122048] rounded-lg shadow p-6">
                <div className="flex items-center justify-center h-64">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0E1A3D]"></div>
                </div>
            </div>
        );
    }

    return (
        <div className="bg-white dark:bg-[#122048] rounded-lg shadow p-6 border border-gray-200 dark:border-gray-700">
            {/* Header */}
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                        {title || (listType === 'direct' ? 'Direct Students' : 'Our Students')}
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                        {subtitle || (listType === 'direct' 
                            ? 'View and manage self-registered students and student-to-student referrals' 
                            : 'View and manage all verified student applications from agents, staff, and super admins')}
                    </p>
                </div>
                {hasPower(user, 'sessions') && (
                    <button
                        onClick={handleSessionRollover}
                        className="px-3 py-2 bg-[#0E1A3D] text-white text-sm rounded-md hover:bg-[#0A1430] transition-colors flex items-center space-x-2 shadow-sm"
                        title="Promote active students to the next year (runs automatically from 1 March)"
                    >
                        <i className="fa-solid fa-forward"></i>
                        <span>Run Session Rollover</span>
                    </button>
                )}
                {showListTypeFilter && (
                    <select
                        value={listType}
                        onChange={(e) => setListType(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">Both</option>
                        <option value="main">Our Students</option>
                        <option value="direct">Direct Students</option>
                    </select>
                )}
                <div className="text-sm text-gray-500 dark:text-gray-300">
                    {totalItems > 0 ? (
                        <>
                            {totalItems} {totalItems === 1 ? 'Student' : 'Students'}
                            {totalPages > 1 && (
                                <span className="ml-2 text-gray-400 dark:text-gray-300">
                                    (Showing {((currentPage - 1) * itemsPerPage) + 1}-{Math.min(currentPage * itemsPerPage, totalItems)} of {totalItems})
                                </span>
                            )}
                        </>
                    ) : (
                        'No students found'
                    )}
                </div>
            </div>

            {/* Search and Sort */}
            <div className="flex flex-col sm:flex-row gap-4 mb-6">
                <div className="flex-1 flex gap-2">
                    <input
                        type="text"
                        placeholder="Search by name, Aadhar, phone, email..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        onKeyDown={handleSearchKeyDown}
                        className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    />
                    <button
                        onClick={handleSearch}
                        className="px-4 py-2 bg-[#0E1A3D] hover:bg-[#0A1430] text-white rounded-md transition-colors flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D] focus:ring-offset-2"
                        title="Search (or press Enter)"
                    >
                        <i className="fa-solid fa-magnifying-glass"></i>
                        <span className="hidden sm:inline">Search</span>
                    </button>
                </div>
                <div className="flex items-center gap-4">
                    <label className="text-sm font-medium text-gray-700 dark:text-gray-300 whitespace-nowrap">
                        Sort by:
                    </label>
                    <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value)}
                        className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D] font-medium"
                    >
                        <option value="latest">Latest First</option>
                        <option value="oldest">Oldest First</option>
                        <option value="name_asc">Name A-Z</option>
                        <option value="name_desc">Name Z-A</option>
                    </select>
                </div>
            </div>

            {/* Filter Controls - Matching ApplicationReview filters */}
            <div className="mb-6 space-y-4">
                {/* Primary Filters */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <select
                        value={filterStatus}
                        onChange={(e) => setFilterStatus(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Status</option>
                        {APPLICATION_STATUS_OPTIONS.map(o => (
                            <option key={o.key} value={o.key}>{o.label}</option>
                        ))}
                    </select>
                    <select
                        value={filterCourse}
                        onChange={(e) => setFilterCourse(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Courses</option>
                        {[...new Set(students.map(student => 
                            student.courseDetails?.selectedCourse || student.courseDetails?.courseName || ''
                        ).filter(Boolean))].sort().map(course => (
                            <option key={typeof course === 'object' ? (course.courseName || course.name) : course} value={typeof course === 'object' ? (course.courseName || course.name) : course}>{typeof course === 'object' ? (course.courseName || course.name) : course}</option>
                        ))}
                    </select>
                    <select
                        value={filterCategory}
                        onChange={(e) => setFilterCategory(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Categories</option>
                        {[...new Set(students.map(student => 
                            student.personalDetails?.category || ''
                        ).filter(Boolean))].sort().map(category => (
                            <option key={category} value={category}>{category}</option>
                        ))}
                    </select>
                    <select
                        value={filterGender}
                        onChange={(e) => setFilterGender(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Gender</option>
                        {[...new Set(students.map(student => 
                            student.personalDetails?.gender || ''
                        ).filter(Boolean))].sort().map(gender => (
                            <option key={gender} value={gender}>{gender}</option>
                        ))}
                    </select>
                    <AdmissionTypeFilter
                        value={filterAdmissionType}
                        onChange={setFilterAdmissionType}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    />
                    <select
                        value={filterAcademicStatus}
                        onChange={(e) => setFilterAcademicStatus(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Academic Status</option>
                        <option value="ACTIVE">Active</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="DISCONTINUED">Discontinued</option>
                    </select>
                    <select
                        value={filterYearOfStudy}
                        onChange={(e) => setFilterYearOfStudy(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Years</option>
                        {[1, 2, 3, 4, 5, 6].map(year => (
                            <option key={year} value={year}>Year {year}</option>
                        ))}
                    </select>

                    {/* Secondary Filters - Geographical */}
                    <select
                        value={filterState}
                        onChange={(e) => setFilterState(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All States</option>
                        {[...new Set(students.map(student => 
                            student.contactDetails?.permanentAddress?.state || ''
                        ).filter(Boolean))].sort().map(state => (
                            <option key={state} value={state}>{state}</option>
                        ))}
                    </select>
                    <select
                        value={filterDistrict}
                        onChange={(e) => setFilterDistrict(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Districts</option>
                        {[...new Set(students.map(student => 
                            student.contactDetails?.permanentAddress?.district || ''
                        ).filter(Boolean))].sort().map(district => (
                            <option key={district} value={district}>{district}</option>
                        ))}
                    </select>
                    <select
                        value={filterCity}
                        onChange={(e) => setFilterCity(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Cities</option>
                        {[...new Set(students.map(student => 
                            student.contactDetails?.permanentAddress?.city || ''
                        ).filter(Boolean))].sort().map(city => (
                            <option key={city} value={city}>{city}</option>
                        ))}
                    </select>
                    <select
                        value={filterStream}
                        onChange={(e) => setFilterStream(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Streams</option>
                        {[...new Set(students.map(student => 
                            student.courseDetails?.stream || ''
                        ).filter(Boolean))].sort().map(stream => (
                            <option key={typeof stream === 'object' ? stream.name : stream} value={typeof stream === 'object' ? stream.name : stream}>{typeof stream === 'object' ? stream.name : stream}</option>
                        ))}
                    </select>

                    {/* Tertiary Filters - College, Campus, and Submitter Role */}
                    <select
                        value={filterCollege}
                        onChange={(e) => setFilterCollege(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Colleges</option>
                        {colleges.map(college => {
                            const collegeId = typeof college === 'object' ? college._id : college;
                            const collegeName = typeof college === 'object' ? college.name : college;
                            return (
                                <option key={collegeId} value={collegeId}>{collegeName}</option>
                            );
                        })}
                    </select>
                    <select
                        value={filterCampus}
                        onChange={(e) => setFilterCampus(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Campuses</option>
                        {Array.from(new Map(students
                            .map(student => {
                                const campus = student.courseDetails?.campus;
                                if (!campus) return null;
                                const campusId = typeof campus === 'object' ? campus._id : campus;
                                const campusName = typeof campus === 'object' ? campus.name : campus;
                                return campusId ? [campusId, campusName] : null;
                            })
                            .filter(Boolean)
                        ).entries()).map(([campusId, campusName]) => (
                            <option key={campusId} value={campusId}>{campusName}</option>
                        ))}
                    </select>
                    <select
                        value={filterSubmitterRole}
                        onChange={(e) => setFilterSubmitterRole(e.target.value)}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Submitters</option>
                        <option value="student">By Student (Direct / Self Registered)</option>
                        <option value="agent">By Agent (All)</option>
                        <optgroup label="Submitted by Agent">
                            {(filters.submitters || [])
                                .filter(s => s.role === 'agent')
                                .map(submitter => (
                                    <option key={submitter.id} value={submitter.id}>
                                        {submitter.name} ({submitter.count} submissions)
                                    </option>
                                ))}
                        </optgroup>
                        <option value="staff">By Staff (All)</option>
                        <optgroup label="Submitted by Staff">
                            {(filters.submitters || [])
                                .filter(s => s.role === 'staff')
                                .map(submitter => (
                                    <option key={submitter.id} value={submitter.id}>
                                        {submitter.name} ({submitter.count} submissions)
                                    </option>
                                ))}
                        </optgroup>
                        <option value="super_admin">By Super Admin</option>
                    </select>
                    {(searchTerm || filterStatus !== 'all' || filterCourse !== 'all' || filterCategory !== 'all' || filterCollege !== 'all' || filterGender !== 'all' || filterDistrict !== 'all' || filterCity !== 'all' || filterState !== 'all' || filterStream !== 'all' || filterCampus !== 'all' || filterAdmissionType !== 'all' || filterAcademicStatus !== 'all' || filterYearOfStudy !== 'all' || filterSubmitterRole !== 'all') && (
                        <button
                            onClick={() => {
                                setSearchTerm('');
                                setDebouncedSearchTerm('');
                                setFilterStatus('all');
                                setFilterCourse('all');
                                setFilterCategory('all');
                                setFilterCollege('all');
                                setFilterGender('all');
                                setFilterDistrict('all');
                                setFilterCity('all');
                                setFilterState('all');
                                setFilterStream('all');
                                setFilterCampus('all');
                                setFilterAdmissionType('all');
                                setFilterAcademicStatus('all');
                                setFilterYearOfStudy('all');
                                setFilterSubmitterRole('all');
                            }}
                            className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors text-sm"
                        >
                            Clear All Filters
                        </button>
                    )}
                </div>
            </div>

            {/* Action Buttons */}
            <div className="mb-4 flex items-center justify-between gap-4 flex-wrap">
                <div className="flex gap-2">
                    {/* Export to Excel Button */}
                    {students.length > 0 && (
                        <button
                            onClick={handleExportToExcel}
                            className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 transition-colors flex items-center space-x-2"
                            title={selectedStudents.length > 0 ? `Export ${selectedStudents.length} selected student(s)` : 'Export all filtered students'}
                        >
                            <i className="fa-solid fa-file-excel"></i>
                            <span>
                                {selectedStudents.length > 0 
                                    ? `Export Selected (${selectedStudents.length})` 
                                    : 'Export to Excel'}
                            </span>
                        </button>
                    )}
                    
                    {/* New Download All Photos Button */}
                    {students.length > 0 && (
                        <button
                            onClick={handleDownloadAllPhotos}
                            className="px-4 py-2 bg-[#004D98] text-white rounded-md hover:bg-[#003B75] transition-colors flex items-center space-x-2"
                            title="Download photos for all filtered students"
                        >
                            <i className="fa-solid fa-download"></i>
                            <span>Download All Photos</span>
                        </button>
                    )}
                </div>

                {/* Bulk Actions Bar */}
                {selectedStudents.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between bg-[#D0E9FB] dark:bg-[#122048]/20 border border-[#D0E9FB] dark:border-purple-800 rounded-lg p-4 flex-1 min-w-[300px] gap-4">
                        <div className="flex items-center space-x-2">
                            <i className="fa-solid fa-check-square text-[#0E1A3D] dark:text-[#BEC6F5]"></i>
                            <span className="text-sm font-medium text-purple-900 dark:text-purple-100">
                                {selectedStudents.length} student{selectedStudents.length > 1 ? 's' : ''} selected
                            </span>
                        </div>
                        <div className="flex items-center space-x-3">
                            {bulkStatusTarget ? (
                                <button
                                    onClick={handleBulkStatus}
                                    className="px-4 py-2 bg-[#0E1A3D] text-white rounded-md hover:bg-[#0A1430] transition-colors flex items-center space-x-2 shadow-sm"
                                >
                                    <i className="fa-solid fa-circle-check"></i>
                                    <span>Move {selectedStudents.length} selected to {bulkStatusLabel(bulkStatusTarget)}</span>
                                </button>
                            ) : (
                                <span className="text-xs text-gray-600 dark:text-gray-300 max-w-xs">{bulkStatusBlockedMessage}</span>
                            )}
                            <button
                                onClick={handleBulkDownloadPhotos}
                                className="px-4 py-2 bg-[#004D98] text-white rounded-md hover:bg-[#003B75] transition-colors flex items-center space-x-2 shadow-sm"
                            >
                                <i className="fa-solid fa-download"></i>
                                <span>Download Photos</span>
                            </button>

                            {hasPower(user, 'migrate_students') && (
                            <button
                                onClick={() => {
                                    setMigrateStudent(null);
                                    setMigrateBulkIds([...selectedStudents]);
                                    setMigrateRole('');
                                    setMigrateMembers([]);
                                    setMigrateSelectedId('');
                                    setShowMigrateModal(true);
                                }}
                                className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 transition-colors flex items-center space-x-2 shadow-sm"
                            >
                                <i className="fa-solid fa-arrow-right"></i>
                                <span>Migrate</span>
                            </button>
                            )}
                            
                            {hasPower(user, 'delete_applications') && (
                                <button
                                    onClick={handleBulkDelete}
                                    className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors flex items-center space-x-2 shadow-sm"
                                >
                                    <i className="fa-solid fa-trash"></i>
                                    <span>Delete</span>
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {paymentStudent && (
                <PaymentManageModal
                    app={paymentStudent}
                    onClose={() => setPaymentStudent(null)}
                    onSaved={(updated) => setStudents((prev) => prev.map((s) => (s._id === updated._id ? { ...s, financialStatus: updated.financialStatus } : s)))}
                />
            )}

            {/* View all students / back to pages */}
            {pageSize >= 20 && (viewAll || totalPages > 1) && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/40 px-4 py-2">
                    <p className="text-sm text-gray-700 dark:text-gray-200" aria-live="polite">
                        {!viewAll
                            ? `Showing one page of ${totalItems} students.`
                            : allProgress
                                ? `Loading all students: ${allProgress.loaded} of ${allProgress.total}. You can keep working while the rest arrive.`
                                : `Showing all ${totalItems} students.`}
                    </p>
                    <button
                        type="button"
                        onClick={toggleViewAll}
                        className="px-3 py-1.5 bg-[#0E1A3D] text-white text-sm rounded-md hover:bg-[#0A1430] transition-colors"
                    >
                        {viewAll ? 'Back to pages' : `View all ${totalItems} students`}
                    </button>
                </div>
            )}

            {/* Students Table */}
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead className="bg-gray-50 dark:bg-gray-700">
                        <tr>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                <input
                                    type="checkbox"
                                    checked={students.length > 0 && students.every(s => selectedIdSet.has(s._id))}
                                    onChange={(e) => handleSelectAll(e.target.checked)}
                                    className="h-4 w-4 text-[#0E1A3D] focus:ring-[#0E1A3D] border-gray-300 rounded"
                                />
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                S.No
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Student
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Father's Name
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Aadhar
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                OTR No.
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                APAAR ID
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Phone
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Email
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Course
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Adm. Type
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Status
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Year / Academic
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Submitted By
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-[#122048] divide-y divide-gray-200 dark:divide-gray-700">
                        {students.length === 0 ? (
                            <tr>
                                <td colSpan="15" className="px-6 py-12 text-center">
                                    <div className="flex flex-col items-center justify-center">
                                        <svg className="h-12 w-12 text-gray-400 dark:text-gray-300 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197m13.5-9a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z" />
                                        </svg>
                                        <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-2">
                                            No students found
                                        </h3>
                                        <p className="text-sm text-gray-500 dark:text-gray-300 mb-4">
                                            {searchTerm || filterStatus !== 'all' || filterCourse !== 'all' || filterCategory !== 'all' || filterCollege !== 'all' || filterGender !== 'all' || filterDistrict !== 'all' || filterCity !== 'all' || filterState !== 'all' || filterStream !== 'all' || filterCampus !== 'all' || filterSubmitterRole !== 'all'
                                                ? 'Try adjusting your search criteria or filters.'
                                                : selectedSession
                                                    ? `No admissions found for the ${selectedSession} academic session.`
                                                    : 'No student applications have been submitted yet.'}
                                        </p>
                                    </div>
                                </td>
                            </tr>
                        ) : (
                            (viewAll ? students.slice(0, visibleCount) : students).map((student, index) => {
                                // Calculate serial number based on current page
                                const serialNumber = ((currentPage - 1) * itemsPerPage) + index + 1;
                                const isSelected = selectedIdSet.has(student._id);
                                // A fresh fetch brings new student objects, so a cached row can never outlive its data
                                const cachedRow = viewAll ? viewAllRowCache.current.get(student) : null;
                                if (cachedRow && cachedRow.isSelected === isSelected && cachedRow.serialNumber === serialNumber) {
                                    return cachedRow.element;
                                }
                                const rowElement = (
                                    <motion.tr
                                        key={student._id}
                                        initial={viewAll ? false : { opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        className="hover:bg-gray-50 dark:hover:bg-gray-700"
                                    >
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <input
                                                type="checkbox"
                                                checked={isSelected}
                                                onChange={(e) => {
                                                    const { checked } = e.target;
                                                    setSelectedStudents((current) => (checked ? [...current, student._id] : current.filter(id => id !== student._id)));
                                                }}
                                                className="h-4 w-4 text-[#0E1A3D] focus:ring-[#0E1A3D] border-gray-300 rounded"
                                            />
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100 text-center">
                                            {serialNumber}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="flex items-center">
                                                <div className="flex-shrink-0 h-10 w-10">
                                                    <div className="h-10 w-10 rounded-full bg-[#D0E9FB] dark:bg-[#122048] flex items-center justify-center">
                                                        <span className="text-sm font-medium text-[#0E1A3D] dark:text-[#C084FC]">
                                                            {student.fullName?.split(' ').map(n => n[0]).join('') || 'S'}
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="ml-4">
                                                    <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                        {student.fullName}
                                                    </div>
                                                    <div className="text-sm text-gray-500 dark:text-gray-300">
                                                        ID: {student.applicationId}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            {student.personalDetails?.fathersName || 'N/A'}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100 font-mono">
                                            {student.aadharNumber}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100 font-mono">
                                            {student.personalDetails?.otrNumber || student.otrNumber || 'Not Available'}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100 font-mono">
                                            {student.personalDetails?.apaarId || student.apaarId || 'Not Available'}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            {student.phone}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            {student.email}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            {student.course}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                                                (student.courseDetails?.admissionType === 'free')
                                                    ? 'bg-green-100 text-green-800'
                                                    : 'bg-blue-100 text-blue-800'
                                            }`}>
                                                {(student.courseDetails?.admissionType === 'free') ? 'Free' : 'Paid'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(student.status)}`}>
                                                {getApplicationStatusLabel(student.status)}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm">
                                            {student.academic?.status ? (
                                                <div>
                                                    <div className="text-gray-900 dark:text-gray-100">Year {student.academic.yearOfStudy}</div>
                                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                                                        student.academic.status === 'ACTIVE' ? 'bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-200'
                                                            : student.academic.status === 'COMPLETED' ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200'
                                                                : 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200'}`}>
                                                        {student.academic.status}
                                                    </span>
                                                </div>
                                            ) : (
                                                <span className="text-gray-400 dark:text-gray-400">-</span>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            <div className="text-sm">
                                                {(() => {
                                                    // Use referredBy (already computed correctly in backend) or submittedBy object
                                                    let submitterName = 'Direct';

                                                    if (student.referredBy && student.referredBy !== 'Direct' && student.referredBy !== 'Unknown' && student.referredBy.trim() !== '') {
                                                        submitterName = student.referredBy.trim();
                                                    } else if (student.submittedBy && student.submittedBy.fullName) {
                                                        submitterName = student.submittedBy.fullName.trim();
                                                    }

                                                    const role = student.submitterRole || 'student';
                                                    const roleCapitalized = role.charAt(0).toUpperCase() + role.slice(1);

                                                    return submitterName && submitterName !== 'Direct' && submitterName !== 'Unknown' && submitterName.trim() !== ''
                                                        ? `${submitterName} (${roleCapitalized})`
                                                        : `Direct (${roleCapitalized})`;
                                                })()}
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                                            <div className="flex space-x-2">
                                                <button
                                                    onClick={() => {
                                                        setSelectedStudent(student);
                                                        setShowDetailsModal(true);
                                                    }}
                                                    className="text-[#004D98] hover:text-blue-900 dark:text-[#60A5FA] dark:hover:text-blue-300"
                                                    title="View Details"
                                                >
                                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                                    </svg>
                                                </button>

                                                {/* Manage payments */}
                                                <button
                                                    onClick={() => setPaymentStudent(student)}
                                                    className="text-green-700 hover:text-green-900 dark:text-green-400 dark:hover:text-green-300"
                                                    title="Manage Payments"
                                                    aria-label={`Manage payments for ${student.personalDetails?.fullName || student.fullName || 'student'}`}
                                                >
                                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 5h12M6 9h12M9 5c3.5 0 5 2 5 4s-1.500 4-5 4H6l8 7" />
                                                    </svg>
                                                </button>

                                                {/* Migrate Student — shown in all lists */}
                                                <button
                                                    onClick={() => {
                                                        setMigrateStudent(student);
                                                        setMigrateBulkIds([]);
                                                        setMigrateRole('');
                                                        setMigrateMembers([]);
                                                        setMigrateSelectedId('');
                                                        setShowMigrateModal(true);
                                                    }}
                                                    className="text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
                                                    title="Migrate Student"
                                                >
                                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                                                    </svg>
                                                </button>


                                                {student.academic?.status === 'ACTIVE' && (
                                                    <button
                                                        onClick={() => handleAcademicStatus(student, 'DISCONTINUED')}
                                                        className="text-red-600 hover:text-red-900 dark:text-red-400 dark:hover:text-red-300 cursor-pointer"
                                                        title="Mark Discontinued (record and payments are kept)"
                                                    >
                                                        <i className="fa-solid fa-user-slash"></i>
                                                    </button>
                                                )}
                                                {student.academic?.status === 'DISCONTINUED' && (
                                                    <button
                                                        onClick={() => handleAcademicStatus(student, 'ACTIVE')}
                                                        className="text-green-600 hover:text-green-900 dark:text-green-400 dark:hover:text-green-300 cursor-pointer"
                                                        title="Reactivate (resumes the same year in the current session)"
                                                    >
                                                        <i className="fa-solid fa-user-check"></i>
                                                    </button>
                                                )}

                                                {/* Step Progression (N -> N+1) Actions */}
                                                {student.status === 'DRAFT' && (
                                                    <button
                                                        onClick={() => handleSubmitApplication(student)}
                                                        className="text-blue-600 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
                                                        title="Submit Application (Move to Submitted)"
                                                    >
                                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                                                        </svg>
                                                    </button>
                                                )}
                                                {(student.status === 'SUBMITTED' || student.status === 'UNDER_REVIEW') && (
                                                    <button
                                                        onClick={() => handleAcceptApplication(student)}
                                                        className="text-green-600 hover:text-green-900 dark:text-green-400 dark:hover:text-green-300 cursor-pointer"
                                                        title="Approve Application"
                                                    >
                                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                                        </svg>
                                                    </button>
                                                )}
                                                {(student.status === 'SUBMITTED' || student.status === 'UNDER_REVIEW') && (
                                                    <button
                                                        onClick={() => {
                                                            setSelectedStudent(student);
                                                            setStatusData({
                                                                status: 'REJECTED',
                                                                notes: '',
                                                                rejectionReason: '',
                                                                rejectionMessage: '',
                                                                rejectionDetails: []
                                                            });
                                                            setShowRejectionForm(true);
                                                            setShowStatusModal(true);
                                                        }}
                                                        className="text-red-600 hover:text-red-900 dark:text-red-400 dark:hover:text-red-300 cursor-pointer"
                                                        title="Reject Application"
                                                    >
                                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                                        </svg>
                                                    </button>
                                                )}
                                                {student.status === 'APPROVED' && (
                                                    <button
                                                        onClick={() => handleCompleteApplication(student)}
                                                        className="text-emerald-600 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-emerald-300 cursor-pointer"
                                                        title="Mark Complete (Graduated)"
                                                    >
                                                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                                                        </svg>
                                                    </button>
                                                )}

                                                {/* Update Status Button */}
                                                <button
                                                    onClick={() => {
                                                        setSelectedStudent(student);
                                                        setStatusData({ 
                                                            status: student.status, 
                                                            notes: '',
                                                            rejectionReason: '',
                                                            rejectionMessage: '',
                                                            rejectionDetails: []
                                                        });
                                                        setShowRejectionForm(student.status === 'REJECTED');
                                                        setShowStatusModal(true);
                                                    }}
                                                    className="text-purple-600 hover:text-purple-900 dark:text-purple-400 dark:hover:text-purple-300 cursor-pointer"
                                                    title="Update Status"
                                                >
                                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                    </svg>
                                                </button>

                                                <button
                                                    onClick={() => {
                                                        const getCampusId = (campus) => {
                                                            if (!campus) return '';
                                                            if (typeof campus === 'string') return campus;
                                                            if (typeof campus === 'object' && campus._id) return campus._id.toString();
                                                            return '';
                                                        };
                                                        
                                                        const initialEditData = {
                                                            personalDetails: {
                                                                fullName: student.personalDetails?.fullName || student.fullName || '',
                                                                fathersName: student.personalDetails?.fathersName || '',
                                                                mothersName: student.personalDetails?.mothersName || '',
                                                                dateOfBirth: student.personalDetails?.dateOfBirth || '',
                                                                gender: student.personalDetails?.gender || '',
                                                                aadharNumber: student.personalDetails?.aadharNumber || student.aadharNumber || '',
                                                                category: student.personalDetails?.category || '',
                                                                apaarId: student.personalDetails?.apaarId || '',
                                                                otrNumber: student.personalDetails?.otrNumber || '',
                                                                status: student.personalDetails?.status || ''
                                                            },
                                                            contactDetails: {
                                                                email: student.contactDetails?.email || student.email || '',
                                                                primaryPhone: student.contactDetails?.primaryPhone || student.phone || '',
                                                                permanentAddress: {
                                                                    street: student.contactDetails?.permanentAddress?.street || student.contactDetails?.address || '',
                                                                    city: student.contactDetails?.permanentAddress?.city || student.contactDetails?.city || '',
                                                                    district: student.contactDetails?.permanentAddress?.district || '',
                                                                    state: student.contactDetails?.permanentAddress?.state || '',
                                                                    pincode: student.contactDetails?.permanentAddress?.pincode || '',
                                                                    country: student.contactDetails?.permanentAddress?.country || 'India'
                                                                }
                                                            },
                                                            courseDetails: {
                                                                selectedCollege: student.courseDetails?.selectedCollege || '',
                                                                institutionName: student.courseDetails?.institutionName || '',
                                                                selectedCourse: student.courseDetails?.selectedCourse || student.courseDetails?.courseName || '',
                                                                customCourse: student.courseDetails?.customCourse || '',
                                                                stream: student.courseDetails?.stream || '',
                                                                campus: getCampusId(student.courseDetails?.campus) || '',
                                                                admissionType: student.courseDetails?.admissionType === 'free' ? 'free' : 'paid'
                                                            },
                                                            guardianDetails: {
                                                                guardianName: student.guardianDetails?.guardianName || '',
                                                                relationship: student.guardianDetails?.relationship || '',
                                                                guardianPhone: student.guardianDetails?.guardianPhone || '',
                                                                guardianEmail: student.guardianDetails?.guardianEmail || ''
                                                            },
                                                            documents: student.documents || {}
                                                        };
                                                        setSelectedStudentForPDF({ formData: initialEditData, application: student });
                                                        setShowApplicationPDF(true);
                                                    }}
                                                    className="text-green-600 hover:text-green-900 dark:text-green-400 dark:hover:text-green-300 ml-2"
                                                    title="Download Application PDF"
                                                >
                                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                                    </svg>
                                                </button>
                                                                {/* Download Profile Photo */}
                                                                {(() => {
                                                                    let photoUrl = null;
                                                                    if (Array.isArray(student.documents)) {
                                                                        const doc = student.documents.find(d => d.documentType === 'passport_photo' || d.type === 'passport_photo');
                                                                        photoUrl = doc?.downloadUrl || doc?.url || doc?.filePath;
                                                                    } else {
                                                                        photoUrl = student.documents?.passport_photo?.downloadUrl || student.documents?.passport_photo?.url || student.documents?.passport_photo?.filePath;
                                                                    }
                                                                    
                                                                    if (!photoUrl) return null;
                                                                    
                                                                    return (
                                                                        <button
                                                                            onClick={() => {
                                                                                const fileName = `photo_${(student.personalDetails?.fullName || student.applicationId || 'student').replace(/\s+/g, '_')}.jpg`;
                                                                                setPhotoPreview({ url: photoUrl, fileName });
                                                                            }}
                                                                            className="text-[#0E1A3D] hover:text-purple-900 dark:text-[#BEC6F5] dark:hover:text-purple-300 ml-2"
                                                                            title="View Profile Photo"
                                                                        >
                                                                            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                                                                            </svg>
                                                                        </button>
                                                                    );
                                                                })()}
                                            </div>
                                        </td>
                                    </motion.tr>
                                );
                                if (viewAll) viewAllRowCache.current.set(student, { element: rowElement, isSelected, serialNumber });
                                return rowElement;
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {viewAll && visibleCount < students.length && (
                <div ref={moreRowsRef} className="py-4 text-center text-sm text-gray-500 dark:text-gray-300">
                    Showing {visibleCount} of {students.length}. Scroll for more.
                </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
                <div className="flex items-center justify-between mt-6">
                    <div className="text-sm text-gray-700 dark:text-gray-300">
                        Showing {((currentPage - 1) * itemsPerPage) + 1} to {Math.min(currentPage * itemsPerPage, totalItems)} of {totalItems} students
                    </div>
                    <div className="flex items-center space-x-2">
                        <button
                            onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                            disabled={currentPage === 1}
                            className="px-3 py-1 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-gray-600"
                        >
                            Previous
                        </button>
                        <div className="flex space-x-1">
                            {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                                let pageNum;
                                if (totalPages <= 5) {
                                    pageNum = i + 1;
                                } else if (currentPage <= 3) {
                                    pageNum = i + 1;
                                } else if (currentPage >= totalPages - 2) {
                                    pageNum = totalPages - 4 + i;
                                } else {
                                    pageNum = currentPage - 2 + i;
                                }
                                return (
                                    <button
                                        key={pageNum}
                                        onClick={() => setCurrentPage(pageNum)}
                                        className={`px-3 py-1 border border-gray-300 dark:border-gray-600 rounded-md text-sm ${currentPage === pageNum
                                            ? 'bg-[#0E1A3D] text-white border-[#0E1A3D]'
                                            : 'bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-600'
                                            }`}
                                    >
                                        {pageNum}
                                    </button>
                                );
                            })}
                        </div>
                        <button
                            onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                            disabled={currentPage === totalPages}
                            className="px-3 py-1 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-gray-600"
                        >
                            Next
                        </button>
                    </div>
                </div>
            )}

            {/* Full Application Details Modal (shared across all dashboards) */}
            {showDetailsModal && selectedStudent && (
                <ApplicationDetailsModal
                    student={selectedStudent}
                    role={user?.role}
                    colleges={colleges}
                    onClose={() => setShowDetailsModal(false)}
                    onEdit={(student) => {
                        setShowDetailsModal(false);
                        openEditModal(student);
                    }}
                    onDocumentUploaded={(doc) => {
                        setSelectedStudent(prev => mergeUploadedDocument(prev, doc));
                        fetchStudents();
                    }}
                    courseExtras={
                        <>
                            <button
                                type="button"
                                disabled={convertingAdmission}
                                onClick={() => handleConvertAdmissionType(selectedStudent.courseDetails?.admissionType === 'free' ? 'paid' : 'free')}
                                className="text-sm px-3 py-1 bg-[#D0E9FB] text-[#0A1430] hover:bg-purple-200 rounded-md disabled:opacity-50"
                            >
                                {convertingAdmission ? 'Converting...' : `Convert to ${selectedStudent.courseDetails?.admissionType === 'free' ? 'Paid' : 'Free'}`}
                            </button>
                            {conversionMissingDocs && (
                                <div className="w-full mt-3 p-3 border border-orange-200 dark:border-orange-900/40 rounded-lg bg-orange-50 dark:bg-orange-900/10">
                                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                        {conversionMissingDocs.length > 0
                                            ? 'Upload these documents required for free admission to complete the conversion:'
                                            : 'All required documents are uploaded. Complete the conversion now.'}
                                    </p>
                                    {conversionMissingDocs.map(doc => (
                                        <div key={doc.key} className="mt-3">
                                            <p className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">{doc.label}</p>
                                            <StaffDocumentUploader
                                                applicationId={selectedStudent._id}
                                                allowedTypes={doc.anyOf || [doc.key]}
                                                onUploaded={(uploaded) => {
                                                    setSelectedStudent(prev => ({
                                                        ...prev,
                                                        documents: [
                                                            ...(Array.isArray(prev.documents) ? prev.documents : []).filter(d => d.documentType !== uploaded.documentType),
                                                            { ...uploaded, uploadedAt: new Date().toISOString() }
                                                        ]
                                                    }));
                                                    setConversionMissingDocs(prev => prev.filter(m => !(m.anyOf || [m.key]).includes(uploaded.documentType)));
                                                }}
                                            />
                                        </div>
                                    ))}
                                    <div className="flex gap-2 mt-3">
                                        <button
                                            type="button"
                                            disabled={convertingAdmission || conversionMissingDocs.length > 0}
                                            onClick={() => handleConvertAdmissionType('free')}
                                            className="text-sm px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            Complete Conversion to Free
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setConversionMissingDocs(null)}
                                            className="text-sm px-3 py-1.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-md"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                </div>
                            )}
                        </>
                    }
                    financialHeaderActions={['APPROVED', 'COMPLETE'].includes(selectedStudent.status) && (
                        <button
                            onClick={() => {
                                setEditingCourseFee(!editingCourseFee);
                                if (!editingCourseFee) {
                                    setCourseFeeInput(selectedStudent.financialStatus?.totalFees || '');
                                }
                            }}
                            className="text-sm px-3 py-1 bg-[#D0E9FB] text-[#0A1430] hover:bg-purple-200 rounded-md"
                        >
                            {editingCourseFee ? 'Cancel' : 'Set Course Fee'}
                        </button>
                    )}
                    financialForm={editingCourseFee && (
                        <form onSubmit={handleUpdateCourseFee} className="mb-4 p-4 border border-[#D0E9FB] bg-white rounded-lg">
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-2">Total Course Fee (₹)</label>
                            <div className="flex gap-2">
                                <input
                                    type="number"
                                    value={courseFeeInput}
                                    onChange={(e) => setCourseFeeInput(e.target.value)}
                                    placeholder="Enter total course fee"
                                    className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                    required
                                />
                                <button
                                    type="submit"
                                    disabled={savingCourseFee}
                                    className="px-4 py-2 bg-[#0E1A3D] text-white rounded-md hover:bg-[#0A1430] disabled:opacity-50"
                                >
                                    {savingCourseFee ? 'Saving...' : 'Save'}
                                </button>
                            </div>
                        </form>
                    )}
                    bankActions={selectedStudent.user?.financialDetails && (
                        <div className="flex gap-2 mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
                            {selectedStudent.user.financialDetails.verificationStatus !== 'VERIFIED' && (
                                <button
                                    onClick={() => handleBankVerification('VERIFIED')}
                                    className="px-3 py-1.5 bg-green-600 text-white text-sm font-medium rounded hover:bg-green-700 transition-colors"
                                >
                                    Verify Details
                                </button>
                            )}
                            {selectedStudent.user.financialDetails.verificationStatus !== 'REJECTED' && (
                                <button
                                    onClick={() => {
                                        const reason = window.prompt('Enter rejection reason for bank details:');
                                        if (reason !== null && reason.trim() !== '') {
                                            handleBankVerification('REJECTED', reason);
                                        }
                                    }}
                                    className="px-3 py-1.5 bg-red-600 text-white text-sm font-medium rounded hover:bg-red-700 transition-colors"
                                >
                                    Reject Details
                                </button>
                            )}
                        </div>
                    )}
                    documentActions={selectedStudent.documents && selectedStudent.documents.length > 0 && (() => {
                        const allApproved = selectedStudent.documents.every(doc => doc.status === 'APPROVED');
                        const openGeneration = (type) => {
                            if (!allApproved) {
                                showError(`Please approve all documents before generating ${type.toUpperCase()}`);
                                return;
                            }
                            const approvedDocs = selectedStudent.documents.filter(doc => doc.status === 'APPROVED');
                            setSelectedDocumentsForGeneration(approvedDocs.map((doc, idx) => doc._id?.toString() || doc.documentType || `doc_${idx}`));
                            setGenerationType(type);
                            setShowDocumentSelectionModal(true);
                        };
                        return (
                            <div className="mt-4 flex space-x-3">
                                <button
                                    onClick={() => openGeneration('pdf')}
                                    disabled={!allApproved}
                                    className={`flex items-center px-4 py-2 rounded-lg transition-colors ${allApproved ? 'bg-[#004D98] text-white hover:bg-[#003B75]' : 'bg-gray-400 text-gray-200 cursor-not-allowed'}`}
                                    title={allApproved ? 'Generate combined PDF' : 'Please approve all documents first'}
                                >
                                    <svg className="h-4 w-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                    </svg>
                                    Generate PDF
                                </button>
                                <button
                                    onClick={() => openGeneration('zip')}
                                    disabled={!allApproved}
                                    className={`flex items-center px-4 py-2 rounded-lg transition-colors ${allApproved ? 'bg-[#0E1A3D] text-white hover:bg-[#0A1430]' : 'bg-gray-400 text-gray-200 cursor-not-allowed'}`}
                                    title={allApproved ? 'Generate ZIP' : 'Please approve all documents first'}
                                >
                                    <svg className="h-4 w-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
                                    </svg>
                                    Generate ZIP
                                </button>
                            </div>
                        );
                    })()}
                    footerActions={
                        <>
                            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Change Stage:</span>
                            {selectedStudent.status === 'DRAFT' && (
                                <button
                                    onClick={() => {
                                        setShowDetailsModal(false);
                                        handleSubmitApplication(selectedStudent);
                                    }}
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md shadow-sm"
                                >
                                    Submit Application
                                </button>
                            )}
                            {(selectedStudent.status === 'SUBMITTED' || selectedStudent.status === 'UNDER_REVIEW') && (
                                <>
                                    <button
                                        onClick={() => {
                                            setShowDetailsModal(false);
                                            handleAcceptApplication(selectedStudent);
                                        }}
                                        className="px-3 py-1.5 text-xs font-medium text-white bg-green-600 hover:bg-green-700 rounded-md shadow-sm"
                                    >
                                        Approve
                                    </button>
                                    <button
                                        onClick={() => {
                                            setShowDetailsModal(false);
                                            setStatusData({
                                                status: 'REJECTED',
                                                notes: '',
                                                rejectionReason: '',
                                                rejectionMessage: '',
                                                rejectionDetails: []
                                            });
                                            setShowRejectionForm(true);
                                            setShowStatusModal(true);
                                        }}
                                        className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md shadow-sm"
                                    >
                                        Reject
                                    </button>
                                </>
                            )}
                            {selectedStudent.status === 'APPROVED' && (
                                <button
                                    onClick={() => {
                                        setShowDetailsModal(false);
                                        handleCompleteApplication(selectedStudent);
                                    }}
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md shadow-sm"
                                >
                                    Mark Complete
                                </button>
                            )}
                            <button
                                onClick={() => {
                                    setShowDetailsModal(false);
                                    setStatusData({
                                        status: selectedStudent.status,
                                        notes: '',
                                        rejectionReason: '',
                                        rejectionMessage: '',
                                        rejectionDetails: []
                                    });
                                    setShowRejectionForm(selectedStudent.status === 'REJECTED');
                                    setShowStatusModal(true);
                                }}
                                className="px-3 py-1.5 text-xs font-medium text-white bg-purple-600 hover:bg-purple-700 rounded-md shadow-sm"
                            >
                                Update Status...
                            </button>
                        </>
                    }
                />
            )}

            {/* Status Update Modal */}
            {showStatusModal && selectedStudent && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" onClick={() => {
                    setShowStatusModal(false);
                    setShowRejectionForm(false);
                    setStatusData({
                        status: '',
                        notes: '',
                        rejectionReason: '',
                        rejectionMessage: '',
                        rejectionDetails: []
                    });
                }}>
                    <div className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                        <div className="p-6">
                            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
                                Update Status - {selectedStudent.fullName || selectedStudent.personalDetails?.fullName}
                            </h3>

                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Status
                                    </label>
                                    <select
                                        value={statusData.status}
                                        onChange={(e) => {
                                            const newStatus = e.target.value;
                                            setStatusData({
                                                ...statusData,
                                                status: newStatus,
                                                rejectionReason: '',
                                                rejectionMessage: '',
                                                rejectionDetails: []
                                            });
                                            setShowRejectionForm(newStatus === 'REJECTED');
                                        }}
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-purple-500"
                                    >
                                        <option value="">Select Status</option>
                                        {APPLICATION_STATUS_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.key === 'COMPLETE' ? 'Complete (Graduated)' : o.label}</option>)}
                                    </select>
                                </div>

                                {/* Rejection Form */}
                                {showRejectionForm && (
                                    <div className="border border-red-200 dark:border-red-800 rounded-lg p-4 bg-red-50 dark:bg-red-900/20">
                                        <h4 className="text-md font-semibold text-red-800 dark:text-red-200 mb-4">
                                            Rejection Details
                                        </h4>

                                        <div className="space-y-4">
                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                    Rejection Reason *
                                                </label>
                                                <select
                                                    value={statusData.rejectionReason}
                                                    onChange={(e) => setStatusData({ ...statusData, rejectionReason: e.target.value })}
                                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-red-500"
                                                >
                                                    <option value="">Select Rejection Reason</option>
                                                    <option value="incomplete_documents">Incomplete Documents</option>
                                                    <option value="invalid_documents">Invalid Documents</option>
                                                    <option value="eligibility_criteria">Does Not Meet Eligibility Criteria</option>
                                                    <option value="document_quality">Poor Document Quality</option>
                                                    <option value="missing_information">Missing Required Information</option>
                                                    <option value="other">Other</option>
                                                </select>
                                            </div>

                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                    Rejection Message *
                                                </label>
                                                <textarea
                                                    value={statusData.rejectionMessage}
                                                    onChange={(e) => setStatusData({ ...statusData, rejectionMessage: e.target.value })}
                                                    rows={3}
                                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-red-500"
                                                    placeholder="Explain what the student needs to do to fix the issues..."
                                                />
                                            </div>

                                            {/* Rejection Details */}
                                            <div>
                                                <div className="flex justify-between items-center mb-2">
                                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                                                        Specific Issues
                                                    </label>
                                                    <button
                                                        type="button"
                                                        onClick={addRejectionDetail}
                                                        className="text-sm bg-red-600 text-white px-3 py-1 rounded hover:bg-red-700"
                                                    >
                                                        + Add Issue
                                                    </button>
                                                </div>

                                                {statusData.rejectionDetails.map((detail, index) => (
                                                    <div key={index} className="border border-gray-200 dark:border-gray-700 rounded-lg p-3 mb-3 bg-white dark:bg-gray-800">
                                                        <div className="flex justify-between items-start mb-2">
                                                            <h5 className="text-sm font-medium text-gray-700 dark:text-gray-300">
                                                                Issue #{index + 1}
                                                            </h5>
                                                            <button
                                                                type="button"
                                                                onClick={() => removeRejectionDetail(index)}
                                                                className="text-red-600 hover:text-red-800 text-sm"
                                                            >
                                                                Remove
                                                            </button>
                                                        </div>

                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                            <div>
                                                                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                                                                    Issue Description
                                                                </label>
                                                                <input
                                                                    type="text"
                                                                    value={detail.issue || ''}
                                                                    onChange={(e) => updateRejectionDetail(index, 'issue', e.target.value)}
                                                                    className="w-full px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-red-500"
                                                                    placeholder="e.g., Certificate is too old"
                                                                />
                                                            </div>

                                                            <div>
                                                                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                                                                    Document Type
                                                                </label>
                                                                <input
                                                                    type="text"
                                                                    value={detail.documentType || ''}
                                                                    onChange={(e) => updateRejectionDetail(index, 'documentType', e.target.value)}
                                                                    className="w-full px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-red-500"
                                                                    placeholder="e.g., 10th Grade Certificate"
                                                                />
                                                            </div>

                                                            <div>
                                                                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                                                                    Action Required
                                                                </label>
                                                                <input
                                                                    type="text"
                                                                    value={detail.actionRequired || ''}
                                                                    onChange={(e) => updateRejectionDetail(index, 'actionRequired', e.target.value)}
                                                                    className="w-full px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-red-500"
                                                                    placeholder="e.g., Provide recent certificate"
                                                                />
                                                            </div>

                                                            <div>
                                                                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                                                                    Priority
                                                                </label>
                                                                <select
                                                                    value={detail.priority || 'High'}
                                                                    onChange={(e) => updateRejectionDetail(index, 'priority', e.target.value)}
                                                                    className="w-full px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-red-500"
                                                                >
                                                                    <option value="High">High</option>
                                                                    <option value="Medium">Medium</option>
                                                                    <option value="Low">Low</option>
                                                                </select>
                                                            </div>
                                                        </div>

                                                        <div className="mt-2">
                                                            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                                                                Specific Feedback
                                                            </label>
                                                            <textarea
                                                                value={detail.specificFeedback || ''}
                                                                onChange={(e) => updateRejectionDetail(index, 'specificFeedback', e.target.value)}
                                                                rows={2}
                                                                className="w-full px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-red-500"
                                                                placeholder="Additional specific feedback for this issue..."
                                                            />
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Notes (Optional)
                                    </label>
                                    <textarea
                                        value={statusData.notes || ''}
                                        onChange={(e) => setStatusData({ ...statusData, notes: e.target.value })}
                                        rows={3}
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-purple-500"
                                        placeholder="Add any notes about this status change..."
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end space-x-3 mt-6">
                                <button
                                    onClick={() => {
                                        setShowStatusModal(false);
                                        setShowRejectionForm(false);
                                        setStatusData({
                                            status: '',
                                            notes: '',
                                            rejectionReason: '',
                                            rejectionMessage: '',
                                            rejectionDetails: []
                                        });
                                    }}
                                    className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-50 dark:hover:bg-gray-700"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleStatusUpdate}
                                    className="px-4 py-2 bg-[#0E1A3D] text-white rounded-md hover:bg-[#0A1430]"
                                >
                                    Update Status
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Edit Modal */}
            {showEditModal && selectedStudent && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col">
                        <div className="p-6 border-b border-gray-200 dark:border-gray-700">
                            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                                Edit Student - {selectedStudent.fullName || selectedStudent.personalDetails?.fullName || 'N/A'}
                            </h3>
                            <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                                Edit all student information fields below
                            </p>
                        </div>
                        <div className="overflow-y-auto flex-1 p-6">
                            <div className="space-y-6">
                                {/* Personal Details Section */}
                                <div>
                                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
                                        Personal Details
                                    </h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Full Name
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.personalDetails?.fullName || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, fullName: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Father's Name
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.personalDetails?.fathersName || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, fathersName: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Mother's Name
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.personalDetails?.mothersName || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, mothersName: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Date of Birth
                                            </label>
                                            <input
                                                type="date"
                                                value={editData.personalDetails?.dateOfBirth || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, dateOfBirth: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Gender
                                            </label>
                                            <select
                                                value={editData.personalDetails?.gender || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, gender: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            >
                                                <option value="">Select Gender</option>
                                                <option value="Male">Male</option>
                                                <option value="Female">Female</option>
                                                <option value="Other">Other</option>
                                                <option value="Prefer not to say">Prefer not to say</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Aadhar Number
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.personalDetails?.aadharNumber || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, aadharNumber: e.target.value.replace(/\D/g, '').slice(0, 12) }
                                                })}
                                                maxLength="12"
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D] disabled:bg-gray-100 dark:disabled:bg-gray-800 disabled:cursor-not-allowed disabled:text-gray-500 dark:disabled:text-gray-400"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                OTR Number
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.personalDetails?.otrNumber || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, otrNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20) }
                                                })}
                                                maxLength="20"
                                                placeholder="Not Available"
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D] disabled:bg-gray-100 dark:disabled:bg-gray-800 disabled:cursor-not-allowed disabled:text-gray-500 dark:disabled:text-gray-400"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                APAAR ID
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.personalDetails?.apaarId || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, apaarId: e.target.value.replace(/\D/g, '').slice(0, 12) }
                                                })}
                                                maxLength="12"
                                                placeholder="Not Available"
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D] disabled:bg-gray-100 dark:disabled:bg-gray-800 disabled:cursor-not-allowed disabled:text-gray-500 dark:disabled:text-gray-400"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Category *
                                            </label>
                                            <select
                                                value={editData.personalDetails?.category || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    personalDetails: { ...editData.personalDetails, category: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                required
                                            >
                                                <option value="">Select Category</option>
                                                <option value="General">General</option>
                                                <option value="OBC">OBC</option>
                                                <option value="SC">SC</option>
                                                <option value="ST">ST</option>
                                                <option value="PwD">PwD</option>
                                            </select>
                                        </div>
                                        {/* Admission Type (Free/Paid): free only for SC/ST and General/OBC (Kisan), never for paid-only courses */}
                                        {(() => {
                                            const cat = editData.personalDetails?.category;
                                            const course = getCoursesForCollege().find(c => c.courseName === editData.courseDetails?.selectedCourse);
                                            const stream = (course?.streams || []).find(st => typeof st === 'object' && st.name === editData.courseDetails?.stream);
                                            const freeAllowed = ['SC', 'ST', 'General', 'OBC'].includes(cat) && !course?.isPaidOnly && !stream?.isPaidOnly;
                                            const admissionType = editData.courseDetails?.admissionType === 'free' && freeAllowed ? 'free' : 'paid';
                                            const setAdmissionType = (type) => setEditData(prev => ({
                                                ...prev,
                                                courseDetails: { ...prev.courseDetails, admissionType: type }
                                            }));
                                            return (
                                                <>
                                                    <div>
                                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                            Admission Type *
                                                        </label>
                                                        <div className="flex items-center gap-6 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md">
                                                            <label className="flex items-center gap-2 cursor-pointer">
                                                                <input type="radio" name="editAdmissionType" checked={admissionType === 'paid'} onChange={() => setAdmissionType('paid')} className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]" />
                                                                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Paid</span>
                                                            </label>
                                                            <label className={`flex items-center gap-2 ${freeAllowed ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}>
                                                                <input type="radio" name="editAdmissionType" checked={admissionType === 'free'} disabled={!freeAllowed} onChange={() => setAdmissionType('free')} className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]" />
                                                                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{['SC', 'ST'].includes(cat) ? 'Free' : 'Free (Kisan)'}</span>
                                                            </label>
                                                        </div>
                                                    </div>
                                                    {admissionType === 'free' && ['General', 'OBC'].includes(cat) && [['pmKisanNumber', 'PM Kisan Number'], ['cmKisanNumber', 'CM Kisan Number']].map(([field, label]) => (
                                                        <div key={field}>
                                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                                {label} <span className="text-xs text-gray-500 dark:text-gray-300">(either one)</span>
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={editData.personalDetails?.[field] || ''}
                                                                onChange={(e) => setEditData(prev => ({
                                                                    ...prev,
                                                                    personalDetails: { ...prev.personalDetails, [field]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20) }
                                                                }))}
                                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                                placeholder="e.g. UP89G70308900G"
                                                                maxLength="20"
                                                            />
                                                        </div>
                                                    ))}
                                                </>
                                            );
                                        })()}
                                    </div>
                                </div>

                                {/* Contact Details Section */}
                                <div className="border-t border-gray-200 dark:border-gray-700 pt-4 mt-4">
                                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
                                        Contact Details
                                    </h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Phone Number *
                                            </label>
                                            <input
                                                type="tel"
                                                value={editData.contactDetails?.primaryPhone || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: { 
                                                        ...editData.contactDetails, 
                                                        primaryPhone: e.target.value.replace(/\D/g, '').slice(0, 10)
                                                    }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                placeholder="Enter 10-digit phone number"
                                                maxLength="10"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                WhatsApp Number
                                            </label>
                                            <input
                                                type="tel"
                                                value={editData.contactDetails?.whatsappNumber || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: { 
                                                        ...editData.contactDetails, 
                                                        whatsappNumber: e.target.value.replace(/\D/g, '').slice(0, 10)
                                                    }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                placeholder="Enter WhatsApp number (optional)"
                                                maxLength="10"
                                            />
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Email Address *
                                            </label>
                                            <input
                                                type="email"
                                                value={editData.contactDetails?.email || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: { 
                                                        ...editData.contactDetails, 
                                                        email: e.target.value.toLowerCase()
                                                    }
                                                })}
                                                style={{ textTransform: 'lowercase' }}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                placeholder="Enter email address"
                                                required
                                            />
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Street Address *
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.contactDetails?.permanentAddress?.street || editData.contactDetails?.address || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: {
                                                        ...editData.contactDetails,
                                                        permanentAddress: {
                                                            ...editData.contactDetails?.permanentAddress,
                                                            street: e.target.value.toUpperCase()
                                                        },
                                                        address: e.target.value.toUpperCase()
                                                    }
                                                })}
                                                style={{ textTransform: 'uppercase' }}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                placeholder="Enter street address"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                City *
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.contactDetails?.permanentAddress?.city || editData.contactDetails?.city || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: {
                                                        ...editData.contactDetails,
                                                        permanentAddress: {
                                                            ...editData.contactDetails?.permanentAddress,
                                                            city: e.target.value.toUpperCase(),
                                                            district: editData.contactDetails?.permanentAddress?.district || ''
                                                        },
                                                        city: e.target.value.toUpperCase()
                                                    }
                                                })}
                                                style={{ textTransform: 'uppercase' }}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                placeholder="Enter city"
                                                required
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                District *
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.contactDetails?.permanentAddress?.district || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: {
                                                        ...editData.contactDetails,
                                                        permanentAddress: {
                                                            ...editData.contactDetails?.permanentAddress,
                                                            city: editData.contactDetails?.permanentAddress?.city || '',
                                                            district: e.target.value.toUpperCase(),
                                                            state: editData.contactDetails?.permanentAddress?.state || '',
                                                            pincode: editData.contactDetails?.permanentAddress?.pincode || ''
                                                        }
                                                    }
                                                })}
                                                style={{ textTransform: 'uppercase' }}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                placeholder="Enter district"
                                                required
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                State *
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.contactDetails?.permanentAddress?.state || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: {
                                                        ...editData.contactDetails,
                                                        permanentAddress: {
                                                            ...editData.contactDetails?.permanentAddress,
                                                            state: e.target.value.toUpperCase()
                                                        }
                                                    }
                                                })}
                                                style={{ textTransform: 'uppercase' }}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                placeholder="Enter state"
                                                required
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Pincode *
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.contactDetails?.permanentAddress?.pincode || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: {
                                                        ...editData.contactDetails,
                                                        permanentAddress: {
                                                            ...editData.contactDetails?.permanentAddress,
                                                            pincode: e.target.value.replace(/\D/g, '').slice(0, 6)
                                                        }
                                                    }
                                                })}
                                                maxLength="6"
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                placeholder="Enter 6-digit pincode"
                                                required
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Country
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.contactDetails?.permanentAddress?.country || 'India'}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    contactDetails: {
                                                        ...editData.contactDetails,
                                                        permanentAddress: {
                                                            ...editData.contactDetails?.permanentAddress,
                                                            country: e.target.value
                                                        }
                                                    }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Guardian Details Section */}
                                <div className="border-t border-gray-200 dark:border-gray-700 pt-4 mt-4">
                                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
                                        Guardian Details
                                    </h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Guardian Name
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.guardianDetails?.guardianName || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    guardianDetails: { ...editData.guardianDetails, guardianName: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Relationship
                                            </label>
                                            <select
                                                value={editData.guardianDetails?.relationship || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    guardianDetails: { ...editData.guardianDetails, relationship: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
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
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Guardian Phone
                                            </label>
                                            <input
                                                type="tel"
                                                value={editData.guardianDetails?.guardianPhone || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    guardianDetails: { ...editData.guardianDetails, guardianPhone: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Guardian Email
                                            </label>
                                            <input
                                                type="email"
                                                value={editData.guardianDetails?.guardianEmail || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    guardianDetails: { ...editData.guardianDetails, guardianEmail: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                    </div>
                                </div>
                                
                                {/* Education Details Section */}
                                <div className="border-t border-gray-200 dark:border-gray-700 pt-4 mt-4">
                                    <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
                                        Education Details
                                    </h4>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Institution Name *
                                            </label>
                                            <select
                                                value={editData.courseDetails?.selectedCollege || ''}
                                                onChange={(e) =>
                                                    setEditData((prev) => ({
                                                        ...prev,
                                                        courseDetails: {
                                                            ...prev.courseDetails,
                                                            selectedCollege: e.target.value,
                                                            selectedCourse: "", // Reset course when college changes
                                                            stream: "", // Reset stream when college changes
                                                            campus: "", // Reset campus when college changes
                                                            institutionName: colleges.find(c => c._id === e.target.value)?.name || ''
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
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Course Name *
                                            </label>
                                            <select
                                                value={editData.courseDetails?.selectedCourse || ''}
                                                onChange={(e) =>
                                                    setEditData((prev) => ({
                                                        ...prev,
                                                        courseDetails: {
                                                            ...prev.courseDetails,
                                                            selectedCourse: e.target.value,
                                                            courseName: e.target.value,
                                                            stream: "", // Reset stream when course changes
                                                        },
                                                    }))
                                                }
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                                required
                                                disabled={!editData.courseDetails?.selectedCollege || getCoursesForCollege().length === 0}
                                            >
                                                <option value="">
                                                    {!editData.courseDetails?.selectedCollege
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
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Campus *
                                            </label>
                                            <select
                                                value={editData.courseDetails?.campus || ""}
                                                onChange={(e) =>
                                                    setEditData((prev) => ({
                                                        ...prev,
                                                        courseDetails: {
                                                            ...prev.courseDetails,
                                                            campus: e.target.value,
                                                        },
                                                    }))
                                                }
                                                className={`w-full px-3 py-2 border-2 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-[#0E1A3D] transition-all ${
                                                    !editData.courseDetails?.selectedCollege 
                                                        ? 'border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-[#122048] text-gray-400' 
                                                        : getCampusesForCollege().length > 0
                                                            ? 'border-purple-300 dark:border-[#0E1A3D] bg-white dark:bg-gray-700 text-gray-900 dark:text-white'
                                                            : 'border-yellow-300 dark:border-yellow-600 bg-yellow-50 dark:bg-yellow-900/20 text-gray-700 dark:text-gray-300'
                                                }`}
                                                required
                                                disabled={!editData.courseDetails?.selectedCollege}
                                            >
                                                <option value="">
                                                    {!editData.courseDetails?.selectedCollege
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
                                        </div>
                                    </div>
                                    
                                    {/* Stream Field - Below the three columns */}
                                    {getStreamsForCourse().length > 0 && (
                                        <div className="mt-4">
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Stream (Optional)
                                            </label>
                                            <select
                                                value={editData.courseDetails?.stream || ''}
                                                onChange={(e) =>
                                                    setEditData((prev) => ({
                                                        ...prev,
                                                        courseDetails: {
                                                            ...prev.courseDetails,
                                                            stream: e.target.value,
                                                        },
                                                    }))
                                                }
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white disabled:bg-gray-100 dark:disabled:bg-gray-800 disabled:cursor-not-allowed disabled:text-gray-500 dark:disabled:text-gray-400"
                                            >
                                                <option value="">Select Stream (Optional)</option>
                                                {getStreamsForCourse().map((stream) => (
                                                    <option key={typeof stream === 'object' ? stream.name : stream} value={typeof stream === 'object' ? stream.name : stream}>{typeof stream === 'object' ? stream.name : stream}</option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                    
                                    {/* Custom Course Field - Show if "Other" is selected */}
                                    {editData.courseDetails?.selectedCourse === 'Other' && (
                                        <div className="mt-4">
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Custom Course (if Other selected)
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.courseDetails?.customCourse || ''}
                                                onChange={(e) => setEditData({
                                                    ...editData,
                                                    courseDetails: { ...editData.courseDetails, customCourse: e.target.value }
                                                })}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D] disabled:bg-gray-100 dark:disabled:bg-gray-800 disabled:cursor-not-allowed disabled:text-gray-500 dark:disabled:text-gray-400"
                                                placeholder="Enter custom course name if 'Other' is selected"
                                            />
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                        <div className="p-6 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#0A1430]/50">
                            <div className="flex justify-end space-x-3">
                                <button
                                    onClick={() => setShowEditModal(false)}
                                    className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-600"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleEdit}
                                    className="px-4 py-2 bg-[#0E1A3D] text-white rounded-md hover:bg-[#0A1430] focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                >
                                    Save Changes
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Document Selection Modal */}
            {showDocumentSelectionModal && selectedStudent && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white dark:bg-[#122048] rounded-lg max-w-2xl w-full max-h-[90vh] overflow-hidden">
                        <div className="flex justify-between items-center p-6 border-b border-gray-200 dark:border-gray-700">
                            <div>
                                <h3 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                                    Select Documents for {generationType === 'pdf' ? 'PDF' : 'ZIP'}
                                </h3>
                                <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                                    Choose which documents to include in the {generationType === 'pdf' ? 'combined PDF' : 'ZIP file'}
                                </p>
                            </div>
                            <button
                                onClick={() => !generating && setShowDocumentSelectionModal(false)}
                                disabled={generating}
                                className="text-gray-400 dark:text-gray-300 hover:text-gray-600 dark:hover:text-gray-300 disabled:opacity-50"
                            >
                                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto max-h-[60vh]">
                            {(() => {
                                const approvedDocs = selectedStudent.documents.filter(doc => doc.status === 'APPROVED');

                                if (approvedDocs.length === 0) {
                                    return (
                                        <div className="text-center py-8 text-gray-500 dark:text-gray-300">
                                            <svg className="h-12 w-12 mx-auto mb-4 text-yellow-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
                                            </svg>
                                            <p>No approved documents available</p>
                                        </div>
                                    );
                                }

                                return (
                                    <div className="space-y-3">
                                        <div className="flex justify-between items-center mb-4">
                                            <span className="text-sm text-gray-600 dark:text-gray-300">
                                                {approvedDocs.length} approved document{approvedDocs.length !== 1 ? 's' : ''} available
                                            </span>
                                            <div className="flex space-x-2">
                                                <button
                                                    onClick={selectAllDocuments}
                                                    className="text-sm text-[#004D98] hover:text-blue-800 dark:text-[#60A5FA]"
                                                >
                                                    Select All
                                                </button>
                                                <button
                                                    onClick={clearDocumentSelection}
                                                    className="text-sm text-gray-600 hover:text-gray-800 dark:text-gray-300"
                                                >
                                                    Clear All
                                                </button>
                                            </div>
                                        </div>

                                        {approvedDocs.map((doc, idx) => {
                                            const label = formatDocumentLabel(doc.documentType, doc.fileName);
                                            const docId = doc._id?.toString() || doc.documentType || `doc_${idx}`;
                                            const isSelected = selectedDocumentsForGeneration.includes(docId);

                                            return (
                                                <div
                                                    key={docId}
                                                    className={`flex items-center p-4 border rounded-lg cursor-pointer transition-colors ${isSelected
                                                        ? 'bg-[#D0E9FB] dark:bg-blue-900/20 border-blue-300 dark:border-blue-700'
                                                        : 'border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                                                        }`}
                                                    onClick={() => toggleDocumentSelection(docId)}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={() => toggleDocumentSelection(docId)}
                                                        className="h-5 w-5 text-[#004D98] rounded focus:ring-[#004D98]"
                                                        onClick={(e) => e.stopPropagation()}
                                                    />
                                                    <div className="ml-4 flex-1">
                                                        <p className="font-medium text-gray-900 dark:text-gray-100">
                                                            {label}
                                                        </p>
                                                        <p className="text-sm text-gray-600 dark:text-gray-300">
                                                            {doc.fileName || doc.documentType}
                                                        </p>
                                                        <span className="inline-block mt-1 px-2 py-0.5 text-xs rounded bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
                                                            APPROVED
                                                        </span>
                                                    </div>
                                                    {isSelected && (
                                                        <svg className="h-6 w-6 text-[#004D98]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                                        </svg>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })()}
                        </div>

                        <div className="flex justify-end space-x-3 p-6 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#0A1430]/50">
                            <button
                                onClick={() => !generating && setShowDocumentSelectionModal(false)}
                                disabled={generating}
                                className="px-4 py-2 text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleConfirmGeneration}
                                disabled={generating || selectedDocumentsForGeneration.length === 0}
                                className={`px-6 py-2 rounded-lg font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed ${generationType === 'pdf'
                                    ? 'bg-[#004D98] hover:bg-[#003B75]'
                                    : 'bg-[#0E1A3D] hover:bg-[#0A1430]'
                                    }`}
                            >
                                {generating ? (
                                    <span className="flex items-center">
                                        <svg className="animate-spin h-4 w-4 mr-2" viewBox="0 0 24 24">
                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none"></circle>
                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                        </svg>
                                        Generating...
                                    </span>
                                ) : (
                                    `Generate ${generationType === 'pdf' ? 'PDF' : 'ZIP'} (${selectedDocumentsForGeneration.length})`
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* PDF Generator Modal */}
            {showApplicationPDF && selectedStudentForPDF && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
                        <ApplicationPDFGenerator
                            formData={selectedStudentForPDF.formData}
                            application={selectedStudentForPDF.application}
                            skipDocumentValidation={true}
                            colleges={colleges}
                            onPDFGenerated={(url) => {
                                // Trigger the download automatically
                                if (url) {
                                    const link = document.createElement('a');
                                    link.href = url;
                                    const studentName = selectedStudentForPDF.formData?.personalDetails?.fullName || 'student';
                                    link.download = `student-application-${studentName}.pdf`;
                                    document.body.appendChild(link);
                                    link.click();
                                    document.body.removeChild(link);
                                }
                                setShowApplicationPDF(false);
                            }}
                            onCancel={() => setShowApplicationPDF(false)}
                        />
                    </div>
                </div>
            )}

            {/* Photo Preview Modal */}
            {photoPreview && (
                <div className="fixed inset-0 z-50 overflow-y-auto">
                    <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
                        <div className="fixed inset-0 transition-opacity" aria-hidden="true">
                            <div className="absolute inset-0 bg-gray-500 opacity-75" onClick={() => setPhotoPreview(null)}></div>
                        </div>
                        <span className="hidden sm:inline-block sm:align-middle sm:h-screen" aria-hidden="true">&#8203;</span>
                        <div className="inline-block align-bottom bg-white dark:bg-[#122048] rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-lg sm:w-full">
                            <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4">
                                <div className="sm:flex sm:items-start">
                                    <div className="mt-3 text-center sm:mt-0 sm:ml-4 sm:text-left w-full">
                                        <h3 className="text-lg leading-6 font-medium text-gray-900 dark:text-gray-100 mb-4">
                                            Passport Photo
                                        </h3>
                                        <div className="mt-2 flex justify-center bg-gray-100 p-4 rounded-lg">
                                            <img 
                                                src={photoPreview.url} 
                                                alt="Student Passport" 
                                                className="max-h-96 max-w-full object-contain rounded border shadow-sm"
                                                crossOrigin="anonymous" 
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="bg-gray-50 px-4 py-3 sm:px-6 sm:flex sm:flex-row-reverse">
                                <button
                                    type="button"
                                    className="w-full inline-flex justify-center rounded-md border border-transparent shadow-sm px-4 py-2 bg-[#0E1A3D] text-base font-medium text-white hover:bg-[#0A1430] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#0E1A3D] sm:ml-3 sm:w-auto sm:text-sm"
                                    onClick={async () => {
                                        try {
                                            const compressed = await compressImageToUnder50KB(photoPreview.url);
                                            if (compressed && compressed.blob) {
                                                const blobUrl = URL.createObjectURL(compressed.blob);
                                                const a = document.createElement('a');
                                                a.href = blobUrl;
                                                // Ensure the filename strictly ends with .jpg
                                                let finalName = photoPreview.fileName;
                                                if (finalName.toLowerCase().endsWith('.jpeg')) {
                                                    finalName = finalName.substring(0, finalName.length - 5) + '.jpg';
                                                } else if (!finalName.toLowerCase().endsWith('.jpg')) {
                                                    finalName += '.jpg';
                                                }
                                                a.download = finalName;
                                                document.body.appendChild(a);
                                                a.click();
                                                document.body.removeChild(a);
                                                setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
                                            } else {
                                                window.open(photoPreview.url, '_blank');
                                            }
                                        } catch (e) {
                                            console.error('Failed to download photo', e);
                                            window.open(photoPreview.url, '_blank');
                                        }
                                    }}
                                >
                                    Download Photo
                                </button>
                                <button
                                    type="button"
                                    className="mt-3 w-full inline-flex justify-center rounded-md border border-gray-300 shadow-sm px-4 py-2 bg-white text-base font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#0E1A3D] sm:mt-0 sm:ml-3 sm:w-auto sm:text-sm"
                                    onClick={() => setPhotoPreview(null)}
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        {/* ===== MIGRATE STUDENT MODAL ===== */}
            {showMigrateModal && (migrateStudent || migrateBulkIds.length > 0) && (
                <div className="fixed inset-0 z-50 overflow-y-auto">
                    <div className="flex items-center justify-center min-h-screen px-4">
                        <div className="fixed inset-0 bg-black bg-opacity-50" onClick={() => setShowMigrateModal(false)} />
                        <div className="relative bg-white dark:bg-[#122048] rounded-xl shadow-2xl w-full max-w-md p-6 z-10">
                            <div className="flex justify-between items-center mb-4">
                                <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">{migrateStudent ? 'Migrate Student' : `Migrate ${migrateBulkIds.length} Students`}</h3>
                                <button onClick={() => setShowMigrateModal(false)} className="text-gray-400 dark:text-gray-300 hover:text-gray-600 dark:hover:text-gray-200">
                                    <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>

                            <p className="text-sm text-gray-500 dark:text-gray-300 mb-5">
                                {migrateStudent ? (
                                    <>Student: <strong className="text-gray-800 dark:text-gray-200">{migrateStudent?.personalDetails?.fullName || 'Unknown'}</strong></>
                                ) : (
                                    <>Selected: <strong className="text-gray-800 dark:text-gray-200">{migrateBulkIds.length} student{migrateBulkIds.length > 1 ? 's' : ''}</strong></>
                                )}
                                <br />Select who referred / influenced this student, or move them to Direct Students.
                            </p>

                            {/* Step 1: Choose Role */}
                            <div className="mb-4">
                                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Referred by</label>
                                <div className="flex gap-2 flex-wrap">
                                    {['student', 'agent', 'staff', 'super_admin'].map(role => (
                                        <button
                                            key={role}
                                            onClick={async () => {
                                                setMigrateRole(role);
                                                setMigrateSelectedId('');
                                                setMigrateMembers([]);
                                                if (role !== 'super_admin' && role !== 'student') {
                                                    try {
                                                        const endpoint = role === 'agent' ? '/api/admin/agents' : '/api/admin/staff';
                                                        const res = await api.get(`${endpoint}?limit=100`);
                                                        const list = role === 'agent' 
                                                            ? (res.data?.data?.agents || res.data?.agents || []) 
                                                            : (res.data?.data?.staff || res.data?.staff || []);
                                                        
                                                        setMigrateMembers(list.map(u => ({
                                                            _id: u._id,
                                                            name: u.fullName || u.name || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email
                                                        })));
                                                    } catch (err) {
                                                        console.error("Error fetching migrate members:", err);
                                                    }
                                                }
                                            }}
                                            className={`px-3 py-2 rounded-lg text-sm font-medium border transition-all ${
                                                migrateRole === role
                                                    ? role === 'agent' ? 'bg-[#004D98] text-white border-[#004D98]'
                                                    : role === 'staff' ? 'bg-[#0E1A3D] text-white border-[#0E1A3D]'
                                                    : 'bg-gray-800 text-white border-gray-800'
                                                    : 'bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-100'
                                            }`}
                                        >
                                            {role === 'super_admin' ? 'Super Admin' : role.charAt(0).toUpperCase() + role.slice(1)}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Step 2: Choose Specific Member (if not super_admin or student) */}
                            {migrateRole && migrateRole !== 'super_admin' && migrateRole !== 'student' && (
                                <div className="mb-5">
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                                        Select {migrateRole === 'agent' ? 'Agent' : 'Staff Member'}
                                    </label>
                                    {migrateMembers.length === 0 ? (
                                        <p className="text-sm text-gray-400 dark:text-gray-300">No {migrateRole}s found.</p>
                                    ) : (
                                        <select
                                            value={migrateSelectedId}
                                            onChange={e => setMigrateSelectedId(e.target.value)}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                        >
                                            <option value="">-- Select {migrateRole} --</option>
                                            {migrateMembers.map(m => (
                                                <option key={m._id} value={m._id}>{m.name}</option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                            )}

                            {/* Step 3: super_admin shortcut — use current admin's ID */}
                            {migrateRole === 'super_admin' && (
                                <div className="mb-5 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg text-sm text-gray-600 dark:text-gray-300">
                                    This student will be assigned under Super Admin directly.
                                </div>
                            )}

                            {/* Step 4: student shortcut — remove referral info */}
                            {migrateRole === 'student' && (
                                <div className="mb-5 p-3 bg-blue-50 dark:bg-blue-900/30 rounded-lg text-sm text-blue-700 dark:text-blue-300">
                                    This student will be converted to a Direct Student. Their referral connection will be removed.
                                </div>
                            )}

                            <div className="flex gap-3 justify-end">
                                <button
                                    onClick={() => setShowMigrateModal(false)}
                                    className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
                                >
                                    Cancel
                                </button>
                                <button
                                    disabled={migrateLoading || !migrateRole || (migrateRole !== 'super_admin' && migrateRole !== 'student' && !migrateSelectedId)}
                                    onClick={async () => {
                                        setMigrateLoading(true);
                                        try {
                                            let referrerId = migrateSelectedId;
                                            const targets = migrateStudent ? [migrateStudent] : getStudentsByIds(migrateBulkIds);
                                            
                                            // For super_admin: get admins list and pick first super_admin, or use a fixed ID
                                            if (migrateRole === 'super_admin') {
                                                const res = await api.get('/api/admin/staff?role=super_admin&limit=1');
                                                const admins = res.data?.data?.staff || res.data?.staff || [];
                                                referrerId = admins[0]?._id;
                                            }

                                            // For Direct Students the backend resolves the student account itself
                                            // (user may not be populated for staff/agent-submitted applications)
                                            if (!referrerId && migrateRole !== 'student') throw new Error('Could not determine referrer ID');

                                            let failed = 0;
                                            let lastError = null;
                                            for (const target of targets) {
                                                try {
                                                    await api.put(`/api/admin/students/${target._id}/migrate`, {
                                                        // For student role (Direct Student) we use the student's own user ID as the submitter
                                                        referrerId: migrateRole === 'student' ? (target.user?._id || target.user) : referrerId,
                                                        referrerRole: migrateRole
                                                    });
                                                } catch (e) {
                                                    failed++;
                                                    lastError = e;
                                                }
                                            }
                                            if (failed === targets.length) throw lastError || new Error('Migration failed');

                                            setShowMigrateModal(false);
                                            if (!migrateStudent) {
                                                setMigrateBulkIds([]);
                                                setSelectedStudents([]);
                                            }
                                            // Refresh the student list
                                            fetchStudents();
                                            const listName = migrateRole === 'student' ? 'Direct Students' : 'Our Students';
                                            const successMsg = targets.length === 1
                                                ? `Student moved to ${listName} list.`
                                                : `${targets.length - failed} of ${targets.length} students moved to ${listName} list.`;
                                            Swal.fire({ icon: failed ? 'warning' : 'success', title: 'Migrated!', text: successMsg, timer: failed ? undefined : 2000, showConfirmButton: !!failed });
                                        } catch (err) {
                                            Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message });
                                        } finally {
                                            setMigrateLoading(false);
                                        }
                                    }}
                                    className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                                >
                                    {migrateLoading ? (
                                        <><span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" /> Migrating...</>
                                    ) : (
                                        <><svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" /></svg> Migrate</>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StudentManagement;