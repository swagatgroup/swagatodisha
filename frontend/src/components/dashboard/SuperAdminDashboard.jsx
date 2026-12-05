import { useState, useEffect, lazy, Suspense } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid } from 'recharts';

import { ClockIcon, Squares2X2Icon, UsersIcon, UserGroupIcon, UserIcon, UserPlusIcon, ClipboardDocumentCheckIcon, GlobeAltIcon, CreditCardIcon, MegaphoneIcon, KeyIcon, DocumentTextIcon, HeartIcon, CurrencyRupeeIcon, FingerPrintIcon } from '@heroicons/react/24/outline';
import { motion } from 'framer-motion';
import { useAuth } from '../../contexts/AuthContext';
import { useDarkMode } from '../../contexts/DarkModeContextSimple';
import { useSession } from '../../contexts/SessionContext';
import DashboardLayout from './DashboardLayout';
import ChatWidget from '../chat/ChatWidget';
import UserManagement from '../admin/UserManagement';
import StudentManagement from '../admin/StudentManagement';
import StudentPasswordReset from '../admin/StudentPasswordReset';
import WebsiteManagement from '../admin/WebsiteManagement';
import ErrorBoundary from '../common/ErrorBoundary';
// RealTimeStudentTracking removed - Socket.IO component
// WebsiteManagementSystem removed - Socket.IO component
import StudentRegistrationWorkflow from './tabs/StudentRegistrationWorkflow';
import ApplicationReview from './tabs/ApplicationReview';
import PaymentManagement from './tabs/PaymentManagement';
import RecentActivity from './tabs/RecentActivity';
import ReferralDashboard from './tabs/ReferralDashboard';
import AccessControl from './tabs/AccessControl';
import ProgressPieChart from './ProgressPieChart';
import PaymentPieChart from './PaymentPieChart';
import StatusFilterRow from './components/StatusFilterRow';
import { APPLICATION_STATUS_OPTIONS, buildStatusChartData } from '../../utils/applicationStatuses';
import {
    showSuccess,
    showError,
    showConfirm,
    showLoading,
    closeLoading,
    handleApiError,
    showSuccessToast,
    showErrorToast
} from '../../utils/sweetAlert';
import api from '../../utils/api';

const AdminAttendanceTab = lazy(() => import('../attendance/AdminAttendanceTab'));

const SuperAdminDashboard = () => {
    const { user } = useAuth();
    const { isDarkMode } = useDarkMode();
    const { selectedSession, courseFilterKey, courseFilterParams } = useSession();
    const [activeSidebarItem, setActiveSidebarItem] = useState('dashboard');
    const [loading, setLoading] = useState(true);
    const [studentView, setStudentView] = useState('combined'); // 'combined' | 'direct' | 'our'
    const [stats, setStats] = useState({
        totalStudents: 0,
        totalAgents: 0,
        totalStaff: 0,
        totalApplications: 0,
        pendingApplications: 0,
        draftApplications: 0,
        submittedApplications: 0,
        underReviewApplications: 0,
        approvedApplications: 0,
        rejectedApplications: 0,
        completeApplications: 0,
        directStudents: { total: 0, draft: 0, submitted: 0, underReview: 0, approved: 0, rejected: 0, complete: 0 },
        ourStudents:    { total: 0, draft: 0, submitted: 0, underReview: 0, approved: 0, rejected: 0, complete: 0 },
    });
    const [studentTableFilter, setStudentTableFilter] = useState('all');
    const [scopedAgentId, setScopedAgentId] = useState(null); // When super admin views one agent's students
    const [scopedStaffId, setScopedStaffId] = useState(null); // When super admin views one staff's students
    const [statModalOpen, setStatModalOpen] = useState(false);
    const [selectedStatKey, setSelectedStatKey] = useState(null);

    // Students table state (copied from StudentManagement)
    const [students, setStudents] = useState([]);
    const [studentsLoading, setStudentsLoading] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterStatus, setFilterStatus] = useState('all');
    const [filterCourse, setFilterCourse] = useState('all');
    const [filterSubmitterRole, setFilterSubmitterRole] = useState('all');
    const [filterAgentId, setFilterAgentId] = useState(null);   // Filter by specific agent ID
    const [filterStaffId, setFilterStaffId] = useState(null);   // Filter by specific staff ID
    const [filterReferralType, setFilterReferralType] = useState('all');
    const [sortBy, setSortBy] = useState('latest');
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalItems, setTotalItems] = useState(0);
    const [itemsPerPage, setItemsPerPage] = useState(20);
    const [selectedStudent, setSelectedStudent] = useState(null);
    const [showDetailsModal, setShowDetailsModal] = useState(false);
    const [showStatusModal, setShowStatusModal] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);
    const [editData, setEditData] = useState({});
    const [statusData, setStatusData] = useState({
        status: '',
        notes: '',
        rejectionReason: '',
        rejectionMessage: '',
        rejectionDetails: []
    });
    const [showRejectionForm, setShowRejectionForm] = useState(false);
    const [filters, setFilters] = useState({
        statuses: ['DRAFT', 'SUBMITTED', 'REJECTED', 'UNDER_REVIEW', 'APPROVED', 'COMPLETE'],
        courses: ['Bachelor of Technology', 'Bachelor of Commerce', 'Bachelor of Arts', 'Bachelor of Science'],
        submitters: []
    });
    const [selectedStudents, setSelectedStudents] = useState([]);
    const [colleges, setColleges] = useState([]);
    const [loadingColleges, setLoadingColleges] = useState(false);
    const isSuperAdmin = user?.role === 'super_admin';
    const sidebarItems = [
        { id: 'dashboard', name: 'Dashboard', icon: <Squares2X2Icon className="mr-3 h-5 w-5" /> },
        { id: 'students', name: 'Our Students', icon: <UsersIcon className="mr-3 h-5 w-5" /> },
        { id: 'direct-students', name: 'Direct Students', icon: <UserPlusIcon className="mr-3 h-5 w-5" /> },
        { id: 'agents', name: 'Agents', icon: <UserGroupIcon className="mr-3 h-5 w-5" /> },
        { id: 'staff', name: 'Staff', icon: <UserIcon className="mr-3 h-5 w-5" /> },
        { id: 'new-registration', name: 'New Registration', icon: <DocumentTextIcon className="mr-3 h-5 w-5" /> },
        { id: 'application-review', name: 'Application Review', icon: <ClipboardDocumentCheckIcon className="mr-3 h-5 w-5" /> },
        { id: 'website-management', name: 'Website Management', icon: <GlobeAltIcon className="mr-3 h-5 w-5" /> },
        { id: 'payment-management', name: 'Payments', icon: <CreditCardIcon className="mr-3 h-5 w-5" /> },
        { id: 'recent-activity', name: 'Recent Activity', icon: <ClockIcon className="mr-3 h-5 w-5" /> },
        { id: 'referrals', name: 'Refer & Earn', icon: <MegaphoneIcon className="mr-3 h-5 w-5" /> },
        { id: 'student-password-reset', name: 'Student Password Reset', icon: <KeyIcon className="mr-3 h-5 w-5" /> },
        { id: 'attendance', name: 'Attendance & Face ID', icon: <FingerPrintIcon className="mr-3 h-5 w-5" /> }
    ];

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
        const fetchAdminData = async (session = selectedSession) => {
            try {
                setLoading(true);
                const statsRes = await api.get(`/api/admin/dashboard/stats?session=${encodeURIComponent(session)}${courseFilterKey ? `&${courseFilterKey}` : ''}`);

                if (statsRes.data?.success) {
                    setStats(statsRes.data.data);
                }
            } catch (error) {
                console.error('Error fetching admin data:', error);
            } finally {
                setLoading(false);
            }
        };

        fetchAdminData(selectedSession);
    }, [selectedSession, courseFilterKey]);

    useEffect(() => {
        fetchColleges();
    }, []);

    // Reset to page 1 when session changes
    useEffect(() => {
        setCurrentPage(1);
    }, [selectedSession, courseFilterKey]);

    // Fetch students for the table
    useEffect(() => {
        if (activeSidebarItem === 'dashboard') {
            fetchStudents();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentPage, searchTerm, filterStatus, filterCourse, filterSubmitterRole, filterAgentId, filterStaffId, filterReferralType, sortBy, selectedSession, courseFilterKey, activeSidebarItem, studentView]);

    const fetchStudents = async () => {
        try {
            setStudentsLoading(true);

            if (!selectedSession) {
                console.error('❌ No session selected!');
                setStudents([]);
                setTotalItems(0);
                return;
            }

            // Map sortBy to backend format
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
                default:
                    backendSortBy = 'createdAt';
                    backendSortOrder = 'desc';
            }

            const params = new URLSearchParams({
                page: currentPage,
                limit: 20,
                session: selectedSession,
                sortBy: backendSortBy,
                sortOrder: backendSortOrder,
                ...(searchTerm && { search: searchTerm }),
                ...(filterStatus !== 'all' && { status: filterStatus }),
                ...(filterCourse !== 'all' && { course: filterCourse }),
                // Only send submitterRole if NOT filtering by specific agent/staff
                ...(filterSubmitterRole !== 'all' && !filterAgentId && !filterStaffId && { submitterRole: filterSubmitterRole }),
                // Dedicated agent/staff ID filters — these are the correct params the backend already supports
                ...(filterAgentId && { agentId: filterAgentId }),
                ...(filterStaffId && { staffId: filterStaffId }),
                ...(filterReferralType !== 'all' && { referralType: filterReferralType }),
                ...(studentView === 'our' && { listType: 'main' }),
                ...(studentView === 'direct' && { listType: 'direct' }),
                ...courseFilterParams
            });

            const response = await api.get(`/api/admin/students?${params}`);

            if (response.data.success) {
                let studentsData = response.data.data.students || [];

                // Frontend sorting fallback removed since backend handles it

                setStudents(studentsData);
                const pagination = response.data.data.pagination || {};
                setTotalPages(pagination.totalPages || 1);
                setTotalItems(pagination.totalItems || 0);
                setItemsPerPage(pagination.itemsPerPage || 20);
                setFilters(response.data.data.filters || {
                    statuses: ['DRAFT', 'SUBMITTED', 'REJECTED', 'UNDER_REVIEW', 'APPROVED', 'COMPLETE'],
                    courses: [],
                    categories: [],
                    submitters: []
                });
            } else {
                throw new Error(response.data.message || 'Failed to fetch students');
            }
        } catch (error) {
            console.error('❌ Error fetching students:', error);
            setStudents([]);
            setTotalPages(1);
            setTotalItems(0);
            setItemsPerPage(20);
        } finally {
            setStudentsLoading(false);
        }
    };

    const getStatusColor = (status) => {
        switch (status) {
            case 'APPROVED': return 'bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-200 dark:bg-green-900/20 dark:text-green-400';
            case 'SUBMITTED': return 'bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200 dark:bg-blue-900/20 dark:text-[#60A5FA]';
            case 'UNDER_REVIEW': return 'bg-yellow-100 dark:bg-yellow-900/40 text-yellow-800 dark:text-yellow-200 dark:bg-yellow-900/20 dark:text-yellow-400';
            case 'REJECTED': return 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200 dark:bg-red-900/20 dark:text-red-400';
            case 'DRAFT': return 'bg-gray-100 dark:bg-gray-800/60 text-gray-800 dark:text-gray-200 dark:bg-[#0A1430]/20 dark:text-gray-300';
            case 'COMPLETE': return 'bg-[#D0E9FB] text-purple-800 dark:bg-[#122048]/20 dark:text-[#BEC6F5]';
            default: return 'bg-gray-100 dark:bg-gray-800/60 text-gray-800 dark:text-gray-200 dark:bg-[#0A1430]/20 dark:text-gray-300';
        }
    };

    const handleSelectAll = (checked) => {
        if (checked) {
            setSelectedStudents(students.map(student => student._id));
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

    const handleAcceptApplication = async (student) => {
        try {
            showLoading('Accepting application...');
            const response = await api.put(`/api/admin/students/${student._id}/status`, {
                status: 'APPROVED',
                notes: 'Application approved by admin'
            });
            closeLoading();
            showSuccess(`${student.fullName}'s application has been approved!`);
            fetchStudents();
            // Refresh stats
            const statsRes = await api.get(`/api/admin/dashboard/stats?session=${encodeURIComponent(selectedSession)}${courseFilterKey ? `&${courseFilterKey}` : ''}`);
            if (statsRes.data?.success) {
                setStats(statsRes.data.data);
            }
        } catch (error) {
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
            const statsRes = await api.get(`/api/admin/dashboard/stats?session=${encodeURIComponent(selectedSession)}${courseFilterKey ? `&${courseFilterKey}` : ''}`);
            if (statsRes.data?.success) {
                setStats(statsRes.data.data);
            }
        } catch (error) {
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
            const statsRes = await api.get(`/api/admin/dashboard/stats?session=${encodeURIComponent(selectedSession)}${courseFilterKey ? `&${courseFilterKey}` : ''}`);
            if (statsRes.data?.success) {
                setStats(statsRes.data.data);
            }
        } catch (error) {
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

    const handleUpdateStatus = async () => {
        if (!selectedStudent) {
            showError('No student selected');
            return;
        }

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
            const response = await api.put(`/api/admin/students/${selectedStudent._id}/status`, statusData);
            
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
            // Refresh stats
            const statsRes = await api.get(`/api/admin/dashboard/stats?session=${encodeURIComponent(selectedSession)}${courseFilterKey ? `&${courseFilterKey}` : ''}`);
            if (statsRes.data?.success) {
                setStats(statsRes.data.data);
            }
        } catch (error) {
            closeLoading();
            handleApiError(error);
        }
    };

    const handleEdit = async () => {
        try {
            showLoading('Updating student...');
            const updatePayload = {
                personalDetails: {
                    ...editData.personalDetails
                },
                contactDetails: {
                    ...editData.contactDetails,
                    permanentAddress: {
                        street: editData.contactDetails?.permanentAddress?.street || editData.contactDetails?.address || '',
                        city: editData.contactDetails?.permanentAddress?.city || editData.contactDetails?.city || '',
                        district: editData.contactDetails?.permanentAddress?.district || '',
                        state: editData.contactDetails?.permanentAddress?.state || '',
                        pincode: editData.contactDetails?.permanentAddress?.pincode || '',
                        country: editData.contactDetails?.permanentAddress?.country || 'India'
                    }
                },
                courseDetails: {
                    ...editData.courseDetails,
                    institutionName: colleges.find(c => c._id === editData.courseDetails?.selectedCollege)?.name || ''
                },
                guardianDetails: {
                    ...editData.guardianDetails
                }
            };

            // Note: Don't delete empty address fields as it can strip required fields like 'district'
            // The backend handles empty strings gracefully

            const response = await api.put(`/api/admin/students/${selectedStudent._id}`, updatePayload);
            
            setShowEditModal(false);
            setEditData({});
            setSelectedStudent(null);
            closeLoading();
            showSuccess('Student updated successfully!');

            // Refresh the student list
            await fetchStudents();
            // Refresh stats
            const statsRes = await api.get(`/api/admin/dashboard/stats?session=${encodeURIComponent(selectedSession)}${courseFilterKey ? `&${courseFilterKey}` : ''}`);
            if (statsRes.data?.success) {
                setStats(statsRes.data.data);
            }
        } catch (error) {
            console.error('Error updating student:', error);
            closeLoading();
            const errorMessage = error.response?.data?.message || error.message || 'Failed to update student';
            showError(errorMessage);
        }
    };

    const handleStudentUpdate = (updatedStudent) => {
        // Refresh dashboard stats when a new student is registered
        if (updatedStudent) {
            showSuccessToast('Student registered successfully!');

            // Refresh stats
            const fetchAdminData = async () => {
                try {
                    const statsRes = await api.get(`/api/admin/dashboard/stats?session=${encodeURIComponent(selectedSession)}${courseFilterKey ? `&${courseFilterKey}` : ''}`);
                    if (statsRes.data?.success) {
                        setStats(statsRes.data.data);
                    }
                } catch (error) {
                    console.error('Error refreshing admin data:', error);
                }
            };

            fetchAdminData();

            // Refresh the student list to show new student on top
            if (activeSidebarItem === 'dashboard') {
                fetchStudents();
            }
        }
    };

    const handleStatClick = (filter) => {
        if (studentView === 'combined') {
            setSelectedStatKey(filter);
            setStatModalOpen(true);
            return;
        }

        const newFilter = filter === 'all' ? 'all' : filter;
        setStudentTableFilter(newFilter);
        setFilterStatus(newFilter);
        setSortBy('latest');
        setCurrentPage(1);
        if (studentView === 'our') {
            setActiveSidebarItem('students');
        } else if (studentView === 'direct') {
            setActiveSidebarItem('direct-students');
        }
    };

    // Reset filter when returning to dashboard
    useEffect(() => {
        if (activeSidebarItem === 'dashboard') {
            setStudentTableFilter('all');
            setFilterStatus('all');
        }
    }, [activeSidebarItem]);

    const renderSidebarContent = () => {
        switch (activeSidebarItem) {
            case 'dashboard':
                return (
                    <div className="space-y-6 bg-transparent">
                        <div>
                            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Super Admin Dashboard</h1>
                            <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">Welcome back, {user?.fullName || 'Admin'}</p>
                        </div>

                        
                        {/* Stats Cards */}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                            {/* Total Students */}
                            <div
                                onClick={() => setActiveSidebarItem('students')}
                                className="bg-white dark:bg-[#122048] p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-white/5 cursor-pointer hover:shadow-md hover:border-[#0E1A3D]/30 transition-all duration-300"
                            >
                                <div className="flex items-center space-x-4">
                                    <div className="p-3 bg-purple-50 dark:bg-purple-900/20 rounded-xl">
                                        <svg className="h-6 w-6 text-[#0E1A3D] dark:text-[#BEC6F5]" fill="currentColor" viewBox="0 0 24 24">
                                            <path fillRule="evenodd" d="M11.54 22.351l.07.04.028.016a.76.76 0 00.723 0l.028-.015.071-.041a16.975 16.975 0 001.144-.742 19.58 19.58 0 002.683-2.282c1.944-1.99 3.963-4.98 3.963-8.827a8.25 8.25 0 00-16.5 0c0 3.846 2.02 6.837 3.963 8.827a19.58 19.58 0 002.682 2.282 16.975 16.975 0 001.145.742zM12 13.5a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd" />
                                        </svg>
                                    </div>
                                    <div>
                                        <p className="text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Total Students</p>
                                        <p className="text-3xl font-bold text-gray-900 dark:text-white mt-1">{stats.totalStudents}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Total Agents */}
                            <div
                                onClick={() => setActiveSidebarItem('agents')}
                                className="bg-white dark:bg-[#122048] p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-white/5 cursor-pointer hover:shadow-md hover:border-[#0E1A3D]/30 transition-all duration-300"
                            >
                                <div className="flex items-center space-x-4">
                                    <div className="p-3 bg-purple-50 dark:bg-purple-900/20 rounded-xl">
                                        <svg className="h-6 w-6 text-[#0E1A3D] dark:text-[#BEC6F5]" fill="currentColor" viewBox="0 0 24 24">
                                            <path fillRule="evenodd" d="M8.25 6.75a3.75 3.75 0 117.5 0 3.75 3.75 0 01-7.5 0zM15.75 9.75a3 3 0 116 0 3 3 0 01-6 0zM2.25 9.75a3 3 0 116 0 3 3 0 01-6 0zM6.31 15.117A6.745 6.745 0 0112 12a6.745 6.745 0 016.709 7.498.75.75 0 01-.372.568A12.696 12.696 0 0112 21.75c-2.305 0-4.47-.612-6.337-1.684a.75.75 0 01-.372-.568 6.787 6.787 0 011.019-4.38z" clipRule="evenodd" />
                                            <path d="M5.082 14.254a8.287 8.287 0 00-1.308 5.135 9.687 9.687 0 01-1.764-.44l-.115-.04a.563.563 0 01-.373-.487l-.01-.121a3.75 3.75 0 016.576-3.036c.32.32.61.666.868 1.042l-3.874-2.052z" />
                                            <path d="M18.918 14.254a8.287 8.287 0 011.308 5.135 9.687 9.687 0 001.764-.44l.115-.04a.563.563 0 00.373-.487l.01-.121a3.75 3.75 0 00-6.576-3.036c-.32.32-.61.666-.868 1.042l3.874-2.052z" />
                                        </svg>
                                    </div>
                                    <div>
                                        <p className="text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Total Agents</p>
                                        <p className="text-3xl font-bold text-gray-900 dark:text-white mt-1">{stats.totalAgents}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Total Staff */}
                            <div
                                onClick={() => setActiveSidebarItem('staff')}
                                className="bg-white dark:bg-[#122048] p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-white/5 cursor-pointer hover:shadow-md hover:border-[#0E1A3D]/30 transition-all duration-300"
                            >
                                <div className="flex items-center space-x-4">
                                    <div className="p-3 bg-purple-50 dark:bg-purple-900/20 rounded-xl">
                                        <svg className="h-6 w-6 text-[#0E1A3D] dark:text-[#BEC6F5]" fill="currentColor" viewBox="0 0 24 24">
                                            <path fillRule="evenodd" d="M3 6a3 3 0 013-3h12a3 3 0 013 3v12a3 3 0 01-3 3H6a3 3 0 01-3-3V6zm4.5 7.5a.75.75 0 01.75.75v2.25a.75.75 0 01-1.5 0v-2.25a.75.75 0 01.75-.75zm3.75-1.5a.75.75 0 00-.75.75v3.75a.75.75 0 001.5 0V12a.75.75 0 00-.75-.75zm3.75-1.5a.75.75 0 00-.75.75v5.25a.75.75 0 001.5 0v-5.25a.75.75 0 00-.75-.75zM9 5.25a.75.75 0 00-.75.75v2.25a.75.75 0 001.5 0V6a.75.75 0 00-.75-.75z" clipRule="evenodd" />
                                        </svg>
                                    </div>
                                    <div>
                                        <p className="text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Total Staff</p>
                                        <p className="text-3xl font-bold text-gray-900 dark:text-white mt-1">{stats.totalStaff}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Referral Conversions */}
                            <div
                                onClick={() => { setActiveSidebarItem('students'); setStudentView('our'); }}
                                className="bg-white dark:bg-[#122048] p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-white/5 cursor-pointer hover:shadow-md hover:border-[#0E1A3D]/30 transition-all duration-300"
                            >
                                <div className="flex items-center space-x-4">
                                    <div className="p-3 bg-green-50 dark:bg-green-900/20 rounded-xl">
                                        <svg className="h-6 w-6 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                                        </svg>
                                    </div>
                                    <div>
                                        <p className="text-sm font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Referral Students</p>
                                        <p className="text-3xl font-bold text-gray-900 dark:text-white mt-1">
                                            {(stats.referralStats?.agentReferred || 0) + (stats.referralStats?.staffReferred || 0) + (stats.referralStats?.superAdminReferred || 0)}
                                        </p>
                                        <p className="text-xs text-gray-400 dark:text-gray-300 mt-1">
                                            {stats.referralStats?.agentReferred || 0} agent · {stats.referralStats?.staffReferred || 0} staff
                                        </p>
                                    </div>
                                </div>
                            </div>
</div>

                        {/* ── Student View Toggle ── */}
                        {(() => {
                            const viewData = {
                                combined: {
                                    label: '🎓 All Students',
                                    total: stats.totalStudents,
                                    draft: stats.draftApplications,
                                    submitted: stats.submittedApplications,
                                    underReview: stats.underReviewApplications,
                                    approved: stats.approvedApplications,
                                    rejected: stats.rejectedApplications,
                                    complete: stats.completeApplications,
                                },
                                direct: {
                                    label: '🌐 Direct Students',
                                    ...stats.directStudents,
                                },
                                our: {
                                    label: '🏫 Our Students',
                                    ...stats.ourStudents,
                                },
                            };
                            const active = viewData[studentView];
                            return (
                                <div className="mt-2">
                                    {/* View Toggle Tabs */}
                                    <div className="flex gap-2 mb-4 bg-gray-100 dark:bg-gray-700 p-1 rounded-xl w-fit">
                                        {[['combined','Dashboard'],['our','Our Students'],['direct','Direct Students']].map(([key, label]) => (
                                            <button
                                                key={key}
                                                onClick={() => setStudentView(key)}
                                                className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-200 ${
                                                    studentView === key
                                                        ? 'bg-white dark:bg-[#122048] text-[#004D98] dark:text-[#60A5FA] shadow-md'
                                                        : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100'
                                                }`}
                                            >
                                                {label}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Description */}
                                    <p className="text-xs text-gray-500 dark:text-gray-300 mb-3">
                                        {studentView === 'combined' && 'Showing all students in this session.'}
                                        {studentView === 'direct' && 'Students who self-registered or used a student referral code.'}
                                        {studentView === 'our' && 'Students registered via dashboard by Super Admin, Staff, or Agent — or via their referral codes.'}
                                    </p>

                                    {/* Unified Status Filters Row */}
                                    <StatusFilterRow counts={active} activeKey={filterStatus} onSelect={handleStatClick} />
                                    
                                    {/* Charts Section + live chats */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 mb-8">
                                        <div className="bg-white dark:bg-[#122048] rounded-xl p-4 shadow-sm border border-gray-100 dark:border-gray-700 flex flex-col items-center justify-center">
                                            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2 w-full text-center">Application Progress</h3>
                                            <div className="w-full max-w-sm">
                                                <ProgressPieChart
                                                    chartData={buildStatusChartData(active)}
                                                    onSectionClick={handleStatClick}
                                                />
                                            </div>
                                        </div>
                                        
                                        <div className="w-full flex justify-center items-center">
                                            <div className="w-full max-w-sm">
                                                <PaymentPieChart
                                                    paymentStats={stats.paymentStats}
                                                />
                                            </div>
                                        </div>

                                        <ChatWidget className="md:col-span-2 xl:col-span-1" />
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Referral Statistics */}
                        {stats.referralStats && studentView !== 'direct' && (
                            <motion.div
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: 0.05 }}
                                className="mt-8 mb-4"
                            >
                                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Registration & Referral Tracking</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                                    <div 
                                        className={`bg-white dark:bg-[#122048] p-4 rounded-lg shadow border border-gray-200 dark:border-gray-700 flex flex-col justify-center items-center cursor-pointer hover:shadow-lg transition-shadow ${filterReferralType === 'self' ? 'ring-2 ring-orange-500' : ''}`}
                                        onClick={() => { setFilterReferralType(filterReferralType === 'self' ? 'all' : 'self'); setCurrentPage(1); }}
                                    >
                                        <p className="text-sm text-gray-500 dark:text-gray-300 font-medium text-center leading-tight">Direct/Self<br/>Registered</p>
                                        <p className="text-2xl font-bold text-orange-600 dark:text-orange-400 mt-1">{stats.referralStats.selfRegistered || 0}</p>
                                    </div>
                                    <div 
                                        className={`bg-white dark:bg-[#122048] p-4 rounded-lg shadow border border-gray-200 dark:border-gray-700 flex flex-col justify-center items-center cursor-pointer hover:shadow-lg transition-shadow ${filterReferralType === 'student' ? 'ring-2 ring-green-500' : ''}`}
                                        onClick={() => { setFilterReferralType(filterReferralType === 'student' ? 'all' : 'student'); setCurrentPage(1); }}
                                    >
                                        <p className="text-sm text-gray-500 dark:text-gray-300 font-medium">Student</p>
                                        <p className="text-2xl font-bold text-green-600 dark:text-green-400 mt-1">{stats.referralStats.studentReferred || 0}</p>
                                    </div>
                                    <div 
                                        className={`bg-white dark:bg-[#122048] p-4 rounded-lg shadow border border-gray-200 dark:border-gray-700 flex flex-col justify-center items-center cursor-pointer hover:shadow-lg transition-shadow ${filterReferralType === 'agent' ? 'ring-2 ring-blue-500' : ''}`}
                                        onClick={() => { setFilterReferralType(filterReferralType === 'agent' ? 'all' : 'agent'); setCurrentPage(1); }}
                                    >
                                        <p className="text-sm text-gray-500 dark:text-gray-300 font-medium">Agent</p>
                                        <p className="text-2xl font-bold text-[#004D98] dark:text-[#60A5FA] mt-1">{stats.referralStats.agentReferred || 0}</p>
                                    </div>
                                    <div 
                                        className={`bg-white dark:bg-[#122048] p-4 rounded-lg shadow border border-gray-200 dark:border-gray-700 flex flex-col justify-center items-center cursor-pointer hover:shadow-lg transition-shadow ${filterReferralType === 'staff' ? 'ring-2 ring-[#0E1A3D]' : ''}`}
                                        onClick={() => { setFilterReferralType(filterReferralType === 'staff' ? 'all' : 'staff'); setCurrentPage(1); }}
                                    >
                                        <p className="text-sm text-gray-500 dark:text-gray-300 font-medium">Staff</p>
                                        <p className="text-2xl font-bold text-[#0E1A3D] dark:text-[#BEC6F5] mt-1">{stats.referralStats.staffReferred || 0}</p>
                                    </div>
                                    <div 
                                        className={`bg-white dark:bg-[#122048] p-4 rounded-lg shadow border border-gray-200 dark:border-gray-700 flex flex-col justify-center items-center cursor-pointer hover:shadow-lg transition-shadow ${filterReferralType === 'super_admin' ? 'ring-2 ring-gray-900 dark:ring-gray-100' : ''}`}
                                        onClick={() => { setFilterReferralType(filterReferralType === 'super_admin' ? 'all' : 'super_admin'); setCurrentPage(1); }}
                                    >
                                        <p className="text-sm text-gray-500 dark:text-gray-300 font-medium">Super Admin</p>
                                        <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-1">{stats.referralStats.superAdminReferred || 0}</p>
                                    </div>
                                </div>
                            </motion.div>
                        )}



                                                {/* Team Members Filter Rows */}
                        <div className="mt-8 mb-6 space-y-6">
                            {/* Staff Row */}
                            {stats.staffMembers && stats.staffMembers.length > 0 && (
                                <motion.div
                                    initial={{ opacity: 0, y: 20 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: 0.05 }}
                                >
                                    <h3 className="text-sm font-semibold text-gray-600 dark:text-gray-300 mb-3 uppercase tracking-wider">Filter by Staff</h3>
                                    <div className="flex flex-wrap gap-3">
                                        {stats.staffMembers.map(staff => (
                                            <button
                                                key={staff._id}
                                                onClick={() => {
        const isActive = scopedStaffId === staff._id;
        setScopedStaffId(isActive ? null : staff._id);
        setScopedAgentId(null);
        setStudentView('our');
        setActiveSidebarItem('students');
    }}
                                                className={`flex-1 min-w-[140px] px-4 py-4 rounded-xl text-sm font-medium transition-all shadow-sm border ${
                                                    scopedStaffId === staff._id
                                                    ? 'bg-[#0E1A3D] text-white border-[#0E1A3D] shadow-md'
                                                    : 'bg-white dark:bg-[#122048] text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-purple-50 dark:hover:bg-gray-800 hover:border-purple-300'
                                                }`}
                                            >
                                                <div className="flex flex-col items-center gap-2">
                                                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold ${
                                                        scopedStaffId === staff._id
                                                        ? 'bg-white/20 text-white'
                                                        : 'bg-purple-100 dark:bg-purple-900/30 text-purple-600'
                                                    }`}>
                                                        {staff.name.charAt(0).toUpperCase()}
                                                    </div>
                                                    <span className="text-center text-xs leading-tight font-semibold line-clamp-2">{staff.name}</span>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </motion.div>
                            )}

                            {/* Agent Row */}
                            {stats.agentMembers && stats.agentMembers.length > 0 && (
                                <motion.div
                                    initial={{ opacity: 0, y: 20 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: 0.1 }}
                                >
                                    <h3 className="text-sm font-semibold text-gray-600 dark:text-gray-300 mb-3 uppercase tracking-wider">Filter by Agent</h3>
                                    <div className="flex flex-wrap gap-3">
                                        {stats.agentMembers.map(agent => (
                                            <button
                                                key={agent._id}
                                                onClick={() => {
        const isActive = scopedAgentId === agent._id;
        setScopedAgentId(isActive ? null : agent._id);
        setScopedStaffId(null);
        setStudentView('our');
        setActiveSidebarItem('students');
    }}
                                                className={`flex-1 min-w-[140px] px-4 py-4 rounded-xl text-sm font-medium transition-all shadow-sm border ${
                                                    scopedAgentId === agent._id
                                                    ? 'bg-[#004D98] text-white border-[#004D98] shadow-md'
                                                    : 'bg-white dark:bg-[#122048] text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-blue-50 dark:hover:bg-gray-800 hover:border-blue-300'
                                                }`}
                                            >
                                                <div className="flex flex-col items-center gap-2">
                                                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold ${
                                                        scopedAgentId === agent._id
                                                        ? 'bg-white/20 text-white'
                                                        : 'bg-blue-100 dark:bg-blue-900/30 text-blue-600'
                                                    }`}>
                                                        {agent.name.charAt(0).toUpperCase()}
                                                    </div>
                                                    <span className="text-center text-xs leading-tight font-semibold line-clamp-2">{agent.name}</span>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </motion.div>
                            )}
                        </div>

                        <ErrorBoundary>
                            <RecentActivity compact onViewAll={() => setActiveSidebarItem('recent-activity')} />
                        </ErrorBoundary>

                        {/* Recent Students - reuses the Our/Direct Students table */}
                        <ErrorBoundary>
                            <StudentManagement
                                listType={studentView === 'direct' ? 'direct' : studentView === 'our' ? 'main' : 'all'}
                                showListTypeFilter
                                pageSize={10}
                                title="Recent Students"
                                subtitle="Last registered students"
                            />
                        </ErrorBoundary>

                    </div>
                );
            case 'students':
                return (
                    <div className="dark:text-gray-100">
                        {/* Banner shown when viewing a specific agent's or staff's students */}
                        {(scopedAgentId || scopedStaffId) && (
                            <div className="mb-4 flex items-center justify-between bg-purple-50 dark:bg-purple-900/20 border border-[#D0E9FB] dark:border-purple-700 rounded-lg px-4 py-2">
                                <span className="text-sm font-medium text-purple-800 dark:text-purple-200">
                                    📋 Showing students scoped to selected {scopedAgentId ? 'agent' : 'staff'}
                                </span>
                                <button
                                    onClick={() => { setScopedAgentId(null); setScopedStaffId(null); }}
                                    className="text-xs text-purple-600 dark:text-purple-300 hover:underline ml-4"
                                >
                                    ✕ Clear filter — show all students
                                </button>
                            </div>
                        )}
                        <ErrorBoundary>
                            <StudentManagement
                                initialFilter={studentTableFilter}
                                listType="main"
                                agentId={scopedAgentId}
                                staffId={scopedStaffId}
                            />
                        </ErrorBoundary>
                    </div>
                );

            case 'student-password-reset':
                return (
                    <div className="dark:text-gray-100">
                        <ErrorBoundary>
                            <StudentPasswordReset />
                        </ErrorBoundary>
                    </div>
                );
            case 'direct-students':
                return (
                    <div className="dark:text-gray-100">
                        <ErrorBoundary>
                            <StudentManagement initialFilter={studentTableFilter} listType="direct" />
                        </ErrorBoundary>
                    </div>
                );
            case 'agents':
                return (
                    <div className="dark:text-gray-100">
                        <UserManagement
                            userType="agents"
                            rowHoverClass="dark:hover:bg-gray-700 hover:bg-gray-50"
                            onViewStudents={(id) => {
                                setScopedAgentId(id);
                                setScopedStaffId(null);
                                setActiveSidebarItem('students');
                            }}
                        />
                    </div>
                );
            case 'staff':
                return (
                    <div className="dark:text-gray-100">
                        <UserManagement
                            userType="staff"
                            rowHoverClass="dark:hover:bg-gray-700 hover:bg-gray-50"
                            onViewStudents={(id) => {
                                setScopedStaffId(id);
                                setScopedAgentId(null);
                                setActiveSidebarItem('students');
                            }}
                        />
                    </div>
                );
            case 'new-registration':
                return (
                    <ErrorBoundary>
                        <StudentRegistrationWorkflow onStudentUpdate={handleStudentUpdate} />
                    </ErrorBoundary>
                );

            case 'application-review':
                return <ApplicationReview userRole="super_admin" />;
            case 'payment-management':
                return <PaymentManagement />;
            case 'recent-activity':
                return <RecentActivity />;
            case 'referrals':
                return <ReferralDashboard />;
            case 'website-management':
                return (
                    <ErrorBoundary>
                        <WebsiteManagement />
                    </ErrorBoundary>
                );
            case 'attendance':
                return (
                    <ErrorBoundary>
                        <Suspense fallback={<div className="p-6 text-gray-500">Loading…</div>}><AdminAttendanceTab /></Suspense>
                    </ErrorBoundary>
                );
            default:
                return <div>Coming Soon...</div>;
        }
    };

    if (loading) {
        return (
            <DashboardLayout
                activeItem={activeSidebarItem}
                onItemClick={setActiveSidebarItem}
                sidebarItems={sidebarItems}
            >
                <div className="flex items-center justify-center h-64">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0E1A3D]"></div>
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout
            activeItem={activeSidebarItem}
            onItemClick={setActiveSidebarItem}
            sidebarItems={sidebarItems}
        >
            {renderSidebarContent()}
            
            {/* Modals for Dashboard tab */}
            {activeSidebarItem === 'dashboard' && showDetailsModal && selectedStudent && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" onClick={() => setShowDetailsModal(false)}>
                    <div className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                        <div className="p-6">
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Student Details</h3>
                                <button onClick={() => setShowDetailsModal(false)} className="text-gray-400 dark:text-gray-300 hover:text-gray-600 dark:text-gray-300">
                                    <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                            <div className="space-y-6">
                                {/* Personal Information */}
                                <div className="bg-gray-50 dark:bg-[#0A1430] rounded-lg p-4">
                                    <h4 className="font-semibold text-lg text-gray-900 dark:text-gray-100 mb-4">Personal Information</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Full Name</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                {(() => {
                                                    const name = selectedStudent.fullName || selectedStudent.personalDetails?.fullName;
                                                    if (!name) return 'N/A';
                                                    if (typeof name === 'object' && name !== null) return name.fullName || name.name || 'N/A';
                                                    return name;
                                                })()}
                                            </p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Father's Name</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.personalDetails?.fathersName || 'N/A'}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Mother's Name</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.personalDetails?.mothersName || 'N/A'}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Gender</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.personalDetails?.gender || 'N/A'}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Date of Birth</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                {selectedStudent.personalDetails?.dateOfBirth ? new Date(selectedStudent.personalDetails.dateOfBirth).toLocaleDateString() : 'N/A'}
                                            </p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Aadhar Number</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.aadharNumber || selectedStudent.personalDetails?.aadharNumber || 'N/A'}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">OTR Number</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.personalDetails?.otrNumber || selectedStudent.otrNumber || 'Not Available'}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">APAAR ID</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.personalDetails?.apaarId || selectedStudent.apaarId || 'Not Available'}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Category</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.personalDetails?.category || selectedStudent.personalDetails?.status || selectedStudent.category || 'N/A'}</p>
                                        </div>
                                    </div>
                                </div>

                                {/* Contact Information */}
                                <div className="bg-gray-50 dark:bg-[#0A1430] rounded-lg p-4">
                                    <h4 className="font-semibold text-lg text-gray-900 dark:text-gray-100 mb-4">Contact Information</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Phone Number</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.phone || selectedStudent.contactDetails?.primaryPhone || 'N/A'}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Email</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.email || selectedStudent.contactDetails?.email || 'N/A'}</p>
                                        </div>
                                    </div>
                                    {selectedStudent.contactDetails?.permanentAddress && (
                                        <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
                                            <h5 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">Permanent Address</h5>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div className="md:col-span-2">
                                                    <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Street Address</label>
                                                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.contactDetails.permanentAddress.street || 'N/A'}</p>
                                                </div>
                                                <div>
                                                    <label className="text-xs font-medium text-gray-500 dark:text-gray-300">City</label>
                                                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.contactDetails.permanentAddress.city || 'N/A'}</p>
                                                </div>
                                                <div>
                                                    <label className="text-xs font-medium text-gray-500 dark:text-gray-300">District</label>
                                                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.contactDetails.permanentAddress.district || 'N/A'}</p>
                                                </div>
                                                <div>
                                                    <label className="text-xs font-medium text-gray-500 dark:text-gray-300">State</label>
                                                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.contactDetails.permanentAddress.state || 'N/A'}</p>
                                                </div>
                                                <div>
                                                    <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Pincode</label>
                                                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.contactDetails.permanentAddress.pincode || 'N/A'}</p>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Course Information */}
                                <div className="bg-gray-50 dark:bg-[#0A1430] rounded-lg p-4">
                                    <h4 className="font-semibold text-lg text-gray-900 dark:text-gray-100 mb-4">Course Details</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Institution Name</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                {(() => {
                                                    const institution = selectedStudent.courseDetails?.institutionName || selectedStudent.institutionName;
                                                    if (institution) {
                                                        if (typeof institution === 'object' && institution !== null) return institution.name || institution.institutionName || 'Swagat Group of Institutions';
                                                        if (/^[0-9a-fA-F]{24}$/.test(institution)) {
                                                            const matched = colleges.find(c => c._id === institution);
                                                            if (matched) return matched.name;
                                                        }
                                                        return institution;
                                                    }
                                                    const college = selectedStudent.courseDetails?.selectedCollege;
                                                    if (college) {
                                                        if (typeof college === 'object' && college !== null) return college.name || college.institutionName || 'Swagat Group of Institutions';
                                                        if (/^[0-9a-fA-F]{24}$/.test(college)) {
                                                            const matched = colleges.find(c => c._id === college);
                                                            if (matched) return matched.name;
                                                        }
                                                        return college;
                                                    }
                                                    return 'Swagat Group of Institutions';
                                                })()}
                                            </p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Course Name</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                {(() => {
                                                    const course = selectedStudent.courseDetails?.selectedCourse || selectedStudent.course;
                                                    if (!course) return 'N/A';
                                                    if (typeof course === 'object' && course !== null) return course.courseName || course.name || 'N/A';
                                                    return course;
                                                })()}
                                            </p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Stream</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                {(() => {
                                                    const stream = selectedStudent.courseDetails?.stream;
                                                    if (!stream) return 'N/A';
                                                    if (typeof stream === 'object' && stream !== null) return stream.name || stream.streamName || 'N/A';
                                                    return stream;
                                                })()}
                                            </p>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Campus</label>
                                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                {(() => {
                                                    const campus = selectedStudent.courseDetails?.campus;
                                                    if (!campus) return 'N/A';
                                                    if (typeof campus === 'object' && campus !== null) return campus.name || campus.campusName || 'N/A';
                                                    return campus;
                                                })()}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* Guardian Information */}
                                {selectedStudent.guardianDetails && (
                                    <div className="bg-gray-50 dark:bg-[#0A1430] rounded-lg p-4">
                                        <h4 className="font-semibold text-lg text-gray-900 dark:text-gray-100 mb-4">Guardian Information</h4>
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                            <div>
                                                <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Guardian Name</label>
                                                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                    {(() => {
                                                        const name = selectedStudent.guardianDetails?.guardianName;
                                                        if (!name) return 'N/A';
                                                        if (typeof name === 'object' && name !== null) return name.guardianName || name.name || 'N/A';
                                                        return name;
                                                    })()}
                                                </p>
                                            </div>
                                            <div>
                                                <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Guardian Phone</label>
                                                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                                    {(() => {
                                                        const phone = selectedStudent.guardianDetails?.guardianPhone;
                                                        if (!phone) return 'N/A';
                                                        if (typeof phone === 'object' && phone !== null) return phone.phone || phone.guardianPhone || 'N/A';
                                                        return phone;
                                                    })()}
                                                </p>
                                            </div>
                                            <div>
                                                <label className="text-xs font-medium text-gray-500 dark:text-gray-300">Relationship</label>
                                                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedStudent.guardianDetails?.relationship || 'N/A'}</p>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div className="mt-6 flex flex-wrap gap-2 justify-between items-center border-t border-gray-200 dark:border-gray-700 pt-4">
                                <div className="flex flex-wrap items-center gap-2">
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
                                </div>
                                <button onClick={() => setShowDetailsModal(false)} className="px-4 py-2 bg-[#0E1A3D] text-white rounded-md hover:bg-[#0A1430]">Close</button>
                            </div>
                        </div>
                    </div>
                </div>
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
                                    onClick={handleUpdateStatus}
                                    className="px-4 py-2 bg-[#0E1A3D] text-white rounded-md hover:bg-[#0A1430]"
                                >
                                    Update Status
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            
            
            {activeSidebarItem === 'dashboard' && showEditModal && selectedStudent && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" onClick={() => setShowEditModal(false)}>
                    <div className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                        <div className="p-6">
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Edit Student</h3>
                                <button onClick={() => {
                                    setShowEditModal(false);
                                    setEditData({});
                                    setSelectedStudent(null);
                                }} className="text-gray-400 dark:text-gray-300 hover:text-gray-600 dark:text-gray-300">
                                    <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>

                            {/* Personal Details */}
                            <div className="border-b border-gray-200 dark:border-gray-700 pb-4 mb-4">
                                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Personal Details</h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Full Name</label>
                                        <input
                                            type="text"
                                            value={editData.personalDetails?.fullName || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                personalDetails: { ...editData.personalDetails, fullName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Father's Name</label>
                                        <input
                                            type="text"
                                            value={editData.personalDetails?.fathersName || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                personalDetails: { ...editData.personalDetails, fathersName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Mother's Name</label>
                                        <input
                                            type="text"
                                            value={editData.personalDetails?.mothersName || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                personalDetails: { ...editData.personalDetails, mothersName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Date of Birth</label>
                                        <input
                                            type="date"
                                            value={editData.personalDetails?.dateOfBirth ? (typeof editData.personalDetails.dateOfBirth === 'string' && editData.personalDetails.dateOfBirth.includes('T') ? editData.personalDetails.dateOfBirth.split('T')[0] : editData.personalDetails.dateOfBirth) : ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                personalDetails: { ...editData.personalDetails, dateOfBirth: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Gender</label>
                                        <select
                                            value={editData.personalDetails?.gender || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                personalDetails: { ...editData.personalDetails, gender: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        >
                                            <option value="">Select Gender</option>
                                            <option value="Male">Male</option>
                                            <option value="Female">Female</option>
                                            <option value="Other">Other</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Aadhar Number</label>
                                        <input
                                            type="text"
                                            value={editData.personalDetails?.aadharNumber || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                personalDetails: { ...editData.personalDetails, aadharNumber: e.target.value.replace(/\D/g, '').slice(0, 12) }
                                            })}
                                            maxLength="12"
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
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
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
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
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Category</label>
                                        <select
                                            value={editData.personalDetails?.category || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                personalDetails: { ...editData.personalDetails, category: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        >
                                            <option value="">Select Category</option>
                                            <option value="General">General</option>
                                            <option value="OBC">OBC</option>
                                            <option value="SC">SC</option>
                                            <option value="ST">ST</option>
                                            <option value="PwD">PwD</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            {/* Contact Details */}
                            <div className="border-b border-gray-200 dark:border-gray-700 pb-4 mb-4">
                                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Contact Details</h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Email</label>
                                        <input
                                            type="email"
                                            value={editData.contactDetails?.email || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                contactDetails: { ...editData.contactDetails, email: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Phone Number</label>
                                        <input
                                            type="tel"
                                            value={editData.contactDetails?.primaryPhone || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                contactDetails: { ...editData.contactDetails, primaryPhone: e.target.value.replace(/\D/g, '').slice(0, 10) }
                                            })}
                                            maxLength="10"
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                                    <div className="md:col-span-2">
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Street Address</label>
                                        <input
                                            type="text"
                                            value={editData.contactDetails?.permanentAddress?.street || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                contactDetails: {
                                                    ...editData.contactDetails,
                                                    permanentAddress: { ...editData.contactDetails?.permanentAddress, street: e.target.value }
                                                }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">City</label>
                                        <input
                                            type="text"
                                            value={editData.contactDetails?.permanentAddress?.city || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                contactDetails: {
                                                    ...editData.contactDetails,
                                                    permanentAddress: { ...editData.contactDetails?.permanentAddress, city: e.target.value }
                                                }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">District</label>
                                        <input
                                            type="text"
                                            value={editData.contactDetails?.permanentAddress?.district || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                contactDetails: {
                                                    ...editData.contactDetails,
                                                    permanentAddress: { ...editData.contactDetails?.permanentAddress, district: e.target.value }
                                                }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">State</label>
                                        <input
                                            type="text"
                                            value={editData.contactDetails?.permanentAddress?.state || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                contactDetails: {
                                                    ...editData.contactDetails,
                                                    permanentAddress: { ...editData.contactDetails?.permanentAddress, state: e.target.value }
                                                }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Pincode</label>
                                        <input
                                            type="text"
                                            value={editData.contactDetails?.permanentAddress?.pincode || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                contactDetails: {
                                                    ...editData.contactDetails,
                                                    permanentAddress: { ...editData.contactDetails?.permanentAddress, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }
                                                }
                                            })}
                                            maxLength="6"
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Country</label>
                                        <input
                                            type="text"
                                            value={editData.contactDetails?.permanentAddress?.country || 'India'}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                contactDetails: {
                                                    ...editData.contactDetails,
                                                    permanentAddress: { ...editData.contactDetails?.permanentAddress, country: e.target.value }
                                                }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Education Details Section */}
                            <div className="border-b border-gray-200 dark:border-gray-700 pb-4 mb-4">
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
                                                        selectedCourse: "",
                                                        stream: "",
                                                        campus: "",
                                                        institutionName: colleges.find(c => c._id === e.target.value)?.name || ''
                                                    },
                                                }))
                                            }
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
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
                                                        stream: "",
                                                    },
                                                }))
                                            }
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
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
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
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
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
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
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            placeholder="Enter custom course name if 'Other' is selected"
                                        />
                                    </div>
                                )}
                            </div>

                            {/* Guardian Details */}
                            <div className="border-b border-gray-200 dark:border-gray-700 pb-4 mb-4">
                                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Guardian Details</h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Guardian Name</label>
                                        <input
                                            type="text"
                                            value={editData.guardianDetails?.guardianName || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                guardianDetails: { ...editData.guardianDetails, guardianName: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Relationship</label>
                                        <select
                                            value={editData.guardianDetails?.relationship || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                guardianDetails: { ...editData.guardianDetails, relationship: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        >
                                            <option value="">Select Relationship</option>
                                            <option value="Father">Father</option>
                                            <option value="Mother">Mother</option>
                                            <option value="Guardian">Guardian</option>
                                            <option value="Other">Other</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Guardian Phone</label>
                                        <input
                                            type="tel"
                                            value={editData.guardianDetails?.guardianPhone || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                guardianDetails: { ...editData.guardianDetails, guardianPhone: e.target.value.replace(/\D/g, '').slice(0, 10) }
                                            })}
                                            maxLength="10"
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Guardian Email</label>
                                        <input
                                            type="email"
                                            value={editData.guardianDetails?.guardianEmail || ''}
                                            onChange={(e) => setEditData({
                                                ...editData,
                                                guardianDetails: { ...editData.guardianDetails, guardianEmail: e.target.value }
                                            })}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Footer */}
                            <div className="mt-6 pt-4 border-t border-gray-200 dark:border-gray-700 flex justify-end space-x-3">
                                <button
                                    onClick={() => {
                                    setShowEditModal(false);
                                        setEditData({});
                                        setSelectedStudent(null);
                                    }}
                                    className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:bg-[#0A1430] dark:hover:bg-gray-700"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleEdit}
                                    className="px-4 py-2 bg-[#0E1A3D] text-white rounded-md hover:bg-[#0A1430]"
                                >
                                    Save Changes
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Stat Split Modal */}
            {statModalOpen && selectedStatKey && (
                <div className="fixed inset-0 z-[100] overflow-y-auto" aria-labelledby="modal-title" role="dialog" aria-modal="true">
                    <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
                        <div className="fixed inset-0 bg-gray-50 dark:bg-[#0A1430]0 bg-opacity-75 transition-opacity" aria-hidden="true" onClick={() => setStatModalOpen(false)}></div>
                        <span className="hidden sm:inline-block sm:align-middle sm:h-screen" aria-hidden="true">&#8203;</span>
                        <div className="inline-block align-bottom bg-white dark:bg-[#122048] rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-lg sm:w-full">
                            <div className="bg-white dark:bg-[#122048] px-4 pt-5 pb-4 sm:p-6 sm:pb-4">
                                <div className="sm:flex sm:items-start">
                                    <div className="mt-3 text-center sm:mt-0 sm:text-left w-full">
                                        <h3 className="text-lg leading-6 font-medium text-gray-900 dark:text-white mb-4" id="modal-title">
                                            Select Category for {selectedStatKey === 'all' ? 'Total Students' : selectedStatKey.replace('_', ' ')}
                                        </h3>
                                        <div className="grid grid-cols-2 gap-4">
                                            <button 
                                                onClick={() => {
                                                    setStudentView('our');
                                                    setFilterStatus(selectedStatKey);
                                                    setStudentTableFilter(selectedStatKey);
                                                    setCurrentPage(1);
                                                    setActiveSidebarItem('students');
                                                    setStatModalOpen(false);
                                                }}
                                                className="flex flex-col items-center p-4 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-[#D0E9FB] dark:hover:bg-gray-700 transition-colors"
                                            >
                                                <span className="text-2xl font-bold text-[#004D98] dark:text-[#60A5FA]">
                                                    {selectedStatKey === 'all' ? (stats.ourStudents?.total || 0) : (stats.ourStudents?.[selectedStatKey === 'UNDER_REVIEW' ? 'underReview' : selectedStatKey.toLowerCase()] || 0)}
                                                </span>
                                                <span className="text-sm font-medium text-gray-600 dark:text-gray-300 mt-1">Our Students</span>
                                            </button>

                                            <button 
                                                onClick={() => {
                                                    setStudentView('direct');
                                                    setFilterStatus(selectedStatKey);
                                                    setStudentTableFilter(selectedStatKey);
                                                    setCurrentPage(1);
                                                    setActiveSidebarItem('direct-students');
                                                    setStatModalOpen(false);
                                                }}
                                                className="flex flex-col items-center p-4 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-[#D0E9FB] dark:hover:bg-gray-700 transition-colors"
                                            >
                                                <span className="text-2xl font-bold text-[#0E1A3D] dark:text-[#BEC6F5]">
                                                    {selectedStatKey === 'all' ? (stats.directStudents?.total || 0) : (stats.directStudents?.[selectedStatKey === 'UNDER_REVIEW' ? 'underReview' : selectedStatKey.toLowerCase()] || 0)}
                                                </span>
                                                <span className="text-sm font-medium text-gray-600 dark:text-gray-300 mt-1">Direct Students</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="bg-gray-50 dark:bg-gray-700 px-4 py-3 sm:px-6 sm:flex sm:flex-row-reverse">
                                <button 
                                    type="button" 
                                    onClick={() => setStatModalOpen(false)}
                                    className="mt-3 w-full inline-flex justify-center rounded-md border border-gray-300 shadow-sm px-4 py-2 bg-white dark:bg-[#122048] text-base font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:bg-[#0A1430] focus:outline-none sm:mt-0 sm:w-auto sm:text-sm"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </DashboardLayout>
    );
};

export default SuperAdminDashboard;
