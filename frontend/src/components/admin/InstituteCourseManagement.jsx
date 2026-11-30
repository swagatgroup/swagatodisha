import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ADMISSION_LEVELS } from '../../utils/qualifications';
import api from '../../utils/api';
import { showSuccessToast, showErrorToast } from '../../utils/sweetAlert';

// Pre-filled when a course is set to BOARD; admins can remove these or add more
const DEFAULT_BOARD_SESSIONS = ['MARCH–MAY', 'JUNE–OCTOBER'];

const InstituteCourseManagement = () => {
    const [colleges, setColleges] = useState([]);
    const [campuses, setCampuses] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [showCollegeForm, setShowCollegeForm] = useState(false);
    const [showCourseForm, setShowCourseForm] = useState(false);
    const [showCampusForm, setShowCampusForm] = useState(false);
    const [editingCollege, setEditingCollege] = useState(null);
    const [editingCourse, setEditingCourse] = useState(null);
    const [editingCampus, setEditingCampus] = useState(null);
    const [selectedCollege, setSelectedCollege] = useState(null);
    const [courses, setCourses] = useState([]);

    const [collegeFormData, setCollegeFormData] = useState({
        name: '',
        feeType: 'Paid',
        isActive: true
    });

    const [courseFormData, setCourseFormData] = useState({
        courseName: '',
        price: 0,
        isPaidOnly: false,
        category: '',
        admissionLevel: '',
        sessions: [],
        semesters: '',
        durationYears: '',
        seatType: 'UNLIMITED',
        seatLimit: '',
        streams: [],
        isActive: true
    });

    const [campusFormData, setCampusFormData] = useState({
        name: '',
        isActive: true
    });

    const [newStream, setNewStream] = useState('');
    const [newSession, setNewSession] = useState('');

    useEffect(() => {
        fetchColleges();
    }, []);

    const fetchColleges = async () => {
        try {
            setLoading(true);
            const response = await api.get('/api/colleges');
            if (response.data.success) {
                setColleges(response.data.data || []);
            }
        } catch (error) {
            console.error('Error fetching colleges:', error);
            showErrorToast('Failed to load institutes');
        } finally {
            setLoading(false);
        }
    };

    const fetchCourses = async (collegeId) => {
        try {
            const response = await api.get(`/api/colleges/${collegeId}/courses`);
            if (response.data.success) {
                setCourses(response.data.data || []);
            }
        } catch (error) {
            console.error('Error fetching courses:', error);
            showErrorToast('Failed to load courses');
        }
    };

    const fetchCampuses = async (collegeId) => {
        if (!collegeId) {
            setCampuses([]);
            return;
        }
        try {
            console.log('Fetching campuses for college:', collegeId);
            const response = await api.get(`/api/colleges/${collegeId}/campuses`);
            console.log('Campuses response:', response.data);
            if (response.data.success) {
                setCampuses(response.data.data || []);
                console.log('Campuses set:', response.data.data);
            } else {
                console.error('Failed to fetch campuses:', response.data);
                setCampuses([]);
            }
        } catch (error) {
            console.error('Error fetching campuses:', error);
            console.error('Error details:', error.response?.data);
            showErrorToast(error.response?.data?.message || 'Failed to load campuses');
            setCampuses([]);
        }
    };

    const handleCollegeSubmit = async (e) => {
        e.preventDefault();
        try {
            setSaving(true);
            const url = editingCollege 
                ? `/api/colleges/${editingCollege._id}` 
                : '/api/colleges';
            const method = editingCollege ? 'put' : 'post';

            // Prepare data
            const submitData = {
                name: collegeFormData.name.trim(),
                feeType: collegeFormData.feeType,
                isActive: collegeFormData.isActive
            };

            const response = await api[method](url, submitData);
            if (response.data.success) {
                showSuccessToast(
                    editingCollege 
                        ? 'Institute updated successfully' 
                        : 'Institute created successfully'
                );
                setShowCollegeForm(false);
                setEditingCollege(null);
                setCollegeFormData({ name: '', feeType: 'Paid', isActive: true });
                fetchColleges();
            }
        } catch (error) {
            console.error('Error saving college:', error);
            showErrorToast(
                error.response?.data?.message || 
                'Failed to save institute'
            );
        } finally {
            setSaving(false);
        }
    };

    // One-click Active/Inactive toggle. Inactive institutes are hidden from the application form.
    const [togglingCollegeId, setTogglingCollegeId] = useState(null);
    const handleToggleCollegeActive = async (college) => {
        const nextActive = college.isActive === false;
        const applyActive = (isActive) => {
            setColleges(prev => prev.map(c => (c._id === college._id ? { ...c, isActive } : c)));
            setSelectedCollege(prev => (prev?._id === college._id ? { ...prev, isActive } : prev));
        };

        applyActive(nextActive); // optimistic
        setTogglingCollegeId(college._id);
        try {
            const response = await api.put(`/api/colleges/${college._id}`, { isActive: nextActive });
            if (!response.data?.success) throw new Error(response.data?.message);
            showSuccessToast(
                nextActive
                    ? `${college.name} is now active and visible in the application form`
                    : `${college.name} is now inactive and hidden from the application form`
            );
        } catch (error) {
            applyActive(!nextActive);
            showErrorToast(error.response?.data?.message || error.message || 'Failed to update institute status');
        } finally {
            setTogglingCollegeId(null);
        }
    };

    // One-click Active/Inactive toggle for courses. Inactive courses are hidden from the application form.
    const [togglingCourseId, setTogglingCourseId] = useState(null);
    const handleToggleCourseActive = async (course) => {
        const nextActive = course.isActive === false;
        const applyActive = (isActive) =>
            setCourses(prev => prev.map(c => (c._id === course._id ? { ...c, isActive } : c)));

        applyActive(nextActive); // optimistic
        setTogglingCourseId(course._id);
        try {
            const response = await api.put(`/api/colleges/${selectedCollege._id}/courses/${course._id}`, { isActive: nextActive });
            if (!response.data?.success) throw new Error(response.data?.message);
            showSuccessToast(
                nextActive
                    ? `${course.courseName} is now active and visible in the application form`
                    : `${course.courseName} is now inactive and hidden from the application form`
            );
        } catch (error) {
            applyActive(!nextActive);
            showErrorToast(error.response?.data?.message || error.message || 'Failed to update course status');
        } finally {
            setTogglingCourseId(null);
        }
    };

    const handleCourseSubmit = async (e) => {
        e.preventDefault();
        if (!selectedCollege) {
            showErrorToast('Please select an institute first');
            return;
        }

        try {
            setSaving(true);
            const url = editingCourse
                ? `/api/colleges/${selectedCollege._id}/courses/${editingCourse._id}`
                : `/api/colleges/${selectedCollege._id}/courses`;
            const method = editingCourse ? 'put' : 'post';

            const response = await api[method](url, courseFormData);
            if (response.data.success) {
                showSuccessToast(
                    editingCourse
                        ? 'Course updated successfully'
                        : 'Course created successfully'
                );
                setShowCourseForm(false);
                setEditingCourse(null);
                setCourseFormData({ courseName: '', price: 0, isPaidOnly: false, category: '', admissionLevel: '', sessions: [], semesters: '', durationYears: '', seatType: 'UNLIMITED', seatLimit: '', streams: [], isActive: true });
                setNewStream('');
                setNewSession('');
                fetchCourses(selectedCollege._id);
            }
        } catch (error) {
            console.error('Error saving course:', error);
            showErrorToast(
                error.response?.data?.message ||
                'Failed to save course'
            );
        } finally {
            setSaving(false);
        }
    };

    const handleEditCollege = (college) => {
        setEditingCollege(college);
        setCollegeFormData({
            name: college.name || '',
            feeType: college.feeType || 'Paid',
            isActive: college.isActive !== false
        });
        setShowCollegeForm(true);
    };

    const handleEditCourse = (course) => {
        setEditingCourse(course);
        setCourseFormData({
            courseName: course.courseName || '',
            price: course.price || 0,
            isPaidOnly: course.isPaidOnly || false,
            category: course.category || '', // older courses have none; the admin picks it on save
            admissionLevel: course.admissionLevel || '',
            sessions: course.sessions || [],
            semesters: course.semesters || '',
            durationYears: course.durationYears || '',
            seatType: course.seatType || 'UNLIMITED', // older courses have none = unlimited
            seatLimit: course.seatLimit || '',
            streams: course.streams ? course.streams.map(s => ({
                name: s.name || s,
                price: s.price || 0,
                isPaidOnly: s.isPaidOnly || false
            })) : [],
            isActive: course.isActive !== false
        });
        setShowCourseForm(true);
    };

    const handleDeleteCollege = async (collegeId) => {
        if (!window.confirm('Are you sure you want to delete this institute? This will also delete all associated courses.')) {
            return;
        }

        try {
            const response = await api.delete(`/api/colleges/${collegeId}`);
            if (response.data.success) {
                showSuccessToast('Institute deleted successfully');
                fetchColleges();
                if (selectedCollege?._id === collegeId) {
                    setSelectedCollege(null);
                    setCourses([]);
                }
            }
        } catch (error) {
            console.error('Error deleting college:', error);
            showErrorToast(
                error.response?.data?.message ||
                'Failed to delete institute'
            );
        }
    };

    const handleDeleteCourse = async (courseId) => {
        if (!window.confirm('Are you sure you want to delete this course?')) {
            return;
        }

        try {
            const response = await api.delete(`/api/colleges/${selectedCollege._id}/courses/${courseId}`);
            if (response.data.success) {
                showSuccessToast('Course deleted successfully');
                fetchCourses(selectedCollege._id);
            }
        } catch (error) {
            console.error('Error deleting course:', error);
            showErrorToast(
                error.response?.data?.message ||
                'Failed to delete course'
            );
        }
    };

    const handleSelectCollege = (college) => {
        setSelectedCollege(college);
        fetchCourses(college._id);
        fetchCampuses(college._id);
        setShowCourseForm(false);
        setEditingCourse(null);
    };

    const addStream = () => {
        if (newStream.trim()) {
            setCourseFormData(prev => ({
                ...prev,
                streams: [...prev.streams, { name: newStream.trim(), price: 0, isPaidOnly: false }]
            }));
            setNewStream('');
        }
    };

    const removeStream = (index) => {
        setCourseFormData(prev => ({
            ...prev,
            streams: prev.streams.filter((_, i) => i !== index)
        }));
    };

    const handleCategoryChange = (category) => {
        setCourseFormData(prev => ({
            ...prev,
            category,
            sessions: category === 'BOARD' && prev.sessions.length === 0 ? [...DEFAULT_BOARD_SESSIONS] : prev.sessions
        }));
    };

    const addSession = () => {
        const session = newSession.trim().toUpperCase();
        if (session && !courseFormData.sessions.includes(session)) {
            setCourseFormData(prev => ({ ...prev, sessions: [...prev.sessions, session] }));
        }
        setNewSession('');
    };

    const removeSession = (index) => {
        setCourseFormData(prev => ({
            ...prev,
            sessions: prev.sessions.filter((_, i) => i !== index)
        }));
    };

    const handleCampusSubmit = async (e) => {
        e.preventDefault();
        if (!selectedCollege) {
            showErrorToast('Please select an institute first');
            return;
        }

        try {
            setSaving(true);
            const url = editingCampus
                ? `/api/colleges/${selectedCollege._id}/campuses/${editingCampus._id}`
                : `/api/colleges/${selectedCollege._id}/campuses`;
            const method = editingCampus ? 'put' : 'post';

            const response = await api[method](url, campusFormData);
            if (response.data.success) {
                showSuccessToast(
                    editingCampus 
                        ? 'Campus updated successfully' 
                        : 'Campus created successfully'
                );
                setShowCampusForm(false);
                setEditingCampus(null);
                setCampusFormData({ name: '', isActive: true });
                fetchCampuses(selectedCollege._id);
            }
        } catch (error) {
            console.error('Error saving campus:', error);
            showErrorToast(
                error.response?.data?.message || 
                'Failed to save campus'
            );
        } finally {
            setSaving(false);
        }
    };

    const handleEditCampus = (campus) => {
        setEditingCampus(campus);
        setCampusFormData({
            name: campus.name || '',
            isActive: campus.isActive !== false
        });
        setShowCampusForm(true);
    };

    const handleDeleteCampus = async (campusId) => {
        if (!selectedCollege) {
            showErrorToast('Please select an institute first');
            return;
        }

        if (!window.confirm('Are you sure you want to delete this campus?')) {
            return;
        }

        try {
            const response = await api.delete(`/api/colleges/${selectedCollege._id}/campuses/${campusId}`);
            if (response.data.success) {
                showSuccessToast('Campus deleted successfully');
                fetchCampuses(selectedCollege._id);
            }
        } catch (error) {
            console.error('Error deleting campus:', error);
            showErrorToast(
                error.response?.data?.message ||
                'Failed to delete campus'
            );
        }
    };

    if (loading) {
        return (
            <div className="flex justify-center items-center py-12">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0E1A3D]"></div>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Header with Add Buttons */}
            <div className="flex justify-between items-center">
                <div>
                    <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                        Institutes, Courses & Campuses
                    </h2>
                    <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                        Manage institutes, courses, streams, and campuses for the registration form
                    </p>
                </div>
                <div className="flex space-x-2">
                    <button
                        onClick={() => {
                            setShowCollegeForm(true);
                            setEditingCollege(null);
                            setCollegeFormData({ name: '', feeType: 'Paid', isActive: true });
                        }}
                        className="px-4 py-2 bg-[#0E1A3D] text-white rounded-lg hover:bg-[#0A1430] transition-colors"
                    >
                        <i className="fa-solid fa-plus mr-2"></i>
                        Add Institute
                    </button>
                </div>
            </div>

            {/* College Form Modal */}
            <AnimatePresence>
                {showCollegeForm && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4"
                        onClick={() => {
                            setShowCollegeForm(false);
                            setEditingCollege(null);
                        }}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            onClick={(e) => e.stopPropagation()}
                            className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-md w-full p-6"
                        >
                            <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">
                                {editingCollege ? 'Edit Institute' : 'Add New Institute'}
                            </h3>
                            <form onSubmit={handleCollegeSubmit} className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Institute Name *
                                    </label>
                                    <input
                                        type="text"
                                        value={collegeFormData.name}
                                        onChange={(e) => setCollegeFormData(prev => ({ ...prev, name: e.target.value }))}
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                        required
                                    />
                                </div>

                                <div className="flex items-center">
                                    <input
                                        type="checkbox"
                                        id="collegeActive"
                                        checked={collegeFormData.isActive}
                                        onChange={(e) => setCollegeFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                                        className="w-4 h-4 text-[#0E1A3D] border-gray-300 rounded focus:ring-[#0E1A3D]"
                                    />
                                    <label htmlFor="collegeActive" className="ml-2 text-sm text-gray-700 dark:text-gray-300">
                                        Active (visible in registration form)
                                    </label>
                                </div>
                                <div className="flex justify-end space-x-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowCollegeForm(false);
                                            setEditingCollege(null);
                                        }}
                                        className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="px-4 py-2 bg-[#0E1A3D] text-white rounded-lg hover:bg-[#0A1430] disabled:opacity-50"
                                    >
                                        {saving ? 'Saving...' : editingCollege ? 'Update' : 'Create'}
                                    </button>
                                </div>
                            </form>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Course Form Modal */}
            <AnimatePresence>
                {showCourseForm && selectedCollege && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4"
                        onClick={() => {
                            setShowCourseForm(false);
                            setEditingCourse(null);
                        }}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            onClick={(e) => e.stopPropagation()}
                            className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-md w-full p-6"
                        >
                            <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">
                                {editingCourse ? 'Edit Course' : 'Add New Course'}
                                <span className="text-sm font-normal text-gray-500 dark:text-gray-300 block mt-1">
                                    for {selectedCollege.name}
                                </span>
                            </h3>
                            <form onSubmit={handleCourseSubmit} className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Course Name *
                                    </label>
                                    <input
                                        type="text"
                                        value={courseFormData.courseName}
                                        onChange={(e) => setCourseFormData(prev => ({ ...prev, courseName: e.target.value }))}
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                        required
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Category *
                                    </label>
                                    <select
                                        value={courseFormData.category}
                                        onChange={(e) => handleCategoryChange(e.target.value)}
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                        required
                                    >
                                        <option value="">Select category</option>
                                        <option value="BOARD">BOARD</option>
                                        <option value="UNIVERSITY">UNIVERSITY</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Admission level *
                                    </label>
                                    <select
                                        value={courseFormData.admissionLevel || ''}
                                        onChange={(e) => setCourseFormData(prev => ({ ...prev, admissionLevel: e.target.value }))}
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                        required
                                    >
                                        <option value="">Select the level of this course</option>
                                        {ADMISSION_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                                    </select>
                                    <p className="text-xs text-gray-500 dark:text-gray-300 mt-1">
                                        {ADMISSION_LEVELS.find((l) => l.value === courseFormData.admissionLevel)?.help
                                            || 'Decides which previous qualifications (marks and certificates) students must enter on the application form.'}
                                    </p>
                                </div>
                                {courseFormData.category === 'BOARD' && (
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                            Sessions * (at least one)
                                        </label>
                                        {courseFormData.sessions.length > 0 && (
                                            <div className="flex flex-wrap gap-2 mb-2">
                                                {courseFormData.sessions.map((session, index) => (
                                                    <span key={session} className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm rounded">
                                                        {session}
                                                        <button
                                                            type="button"
                                                            onClick={() => removeSession(index)}
                                                            className="text-red-600 hover:text-red-800 dark:text-red-400"
                                                            aria-label={`Remove session ${session}`}
                                                        >
                                                            ×
                                                        </button>
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                        <div className="flex space-x-2">
                                            <input
                                                type="text"
                                                value={newSession}
                                                onChange={(e) => setNewSession(e.target.value)}
                                                onKeyPress={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        addSession();
                                                    }
                                                }}
                                                placeholder="e.g. NOVEMBER–JANUARY"
                                                className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                            />
                                            <button
                                                type="button"
                                                onClick={addSession}
                                                className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600"
                                            >
                                                Add
                                            </button>
                                        </div>
                                    </div>
                                )}
                                {courseFormData.category === 'UNIVERSITY' && (
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                            Number of Semesters *
                                        </label>
                                        <input
                                            type="number"
                                            min="1"
                                            step="1"
                                            value={courseFormData.semesters}
                                            onChange={(e) => setCourseFormData(prev => ({ ...prev, semesters: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                            placeholder="e.g. 6"
                                            required
                                        />
                                    </div>
                                )}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Duration (years) *
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        value={courseFormData.durationYears}
                                        onChange={(e) => setCourseFormData(prev => ({ ...prev, durationYears: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))}
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                        placeholder="e.g. 4 for a 2024–2028 course"
                                        required
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Seats *
                                    </label>
                                    <div className="flex items-center gap-6 mb-2">
                                        {['UNLIMITED', 'LIMITED'].map(type => (
                                            <label key={type} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                                                <input
                                                    type="radio"
                                                    name="courseSeatType"
                                                    checked={courseFormData.seatType === type}
                                                    onChange={() => setCourseFormData(prev => ({ ...prev, seatType: type }))}
                                                    className="w-4 h-4 text-[#0E1A3D] border-gray-300 focus:ring-[#0E1A3D]"
                                                />
                                                {type === 'LIMITED' ? 'Limited' : 'Unlimited'}
                                            </label>
                                        ))}
                                    </div>
                                    {courseFormData.seatType === 'LIMITED' && (
                                        <input
                                            type="number"
                                            min="1"
                                            step="1"
                                            value={courseFormData.seatLimit}
                                            onChange={(e) => setCourseFormData(prev => ({ ...prev, seatLimit: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                            placeholder="Seats per batch (year), e.g. 30"
                                            required
                                        />
                                    )}
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Streams (Optional)
                                    </label>
                                    <div className="flex space-x-2 mb-2">
                                        <input
                                            type="text"
                                            value={newStream}
                                            onChange={(e) => setNewStream(e.target.value)}
                                            onKeyPress={(e) => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    addStream();
                                                }
                                            }}
                                            placeholder="Enter stream name"
                                            className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                        />
                                        <button
                                            type="button"
                                            onClick={addStream}
                                            className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600"
                                        >
                                            Add
                                        </button>
                                    </div>
                                    {courseFormData.streams.length > 0 && (
                                        <div className="flex flex-col gap-3 mt-4">
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                                                Manage Streams (Fee & Scholarship)
                                            </label>
                                            {courseFormData.streams.map((stream, index) => (
                                                <div
                                                    key={index}
                                                    className="flex flex-col sm:flex-row gap-3 items-start sm:items-center p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg border border-gray-200 dark:border-gray-600"
                                                >
                                                    <div className="flex-1 font-medium text-gray-900 dark:text-gray-100">
                                                        {stream.name}
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-gray-500 dark:text-gray-300">₹</span>
                                                        <input
                                                            type="text"
                                                            inputMode="numeric"
                                                            pattern="[0-9]*"
                                                            value={stream.price === 0 ? '' : stream.price}
                                                            onChange={(e) => {
                                                                const val = e.target.value.replace(/[^0-9]/g, '');
                                                                const newPrice = val === '' ? 0 : parseInt(val, 10);
                                                                setCourseFormData(prev => ({
                                                                    ...prev,
                                                                    streams: prev.streams.map((s, i) => i === index ? { ...s, price: newPrice } : s)
                                                                }));
                                                            }}
                                                            className="w-24 px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded focus:ring-2 focus:ring-[#0E1A3D] dark:bg-[#122048] dark:text-white"
                                                            placeholder="Fee"
                                                        />
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="checkbox"
                                                            id={`streamPaid-${index}`}
                                                            checked={stream.isPaidOnly}
                                                            onChange={(e) => {
                                                                setCourseFormData(prev => ({
                                                                    ...prev,
                                                                    streams: prev.streams.map((s, i) => i === index ? { ...s, isPaidOnly: e.target.checked } : s)
                                                                }));
                                                            }}
                                                            className="w-4 h-4 text-[#0E1A3D] rounded"
                                                        />
                                                        <label htmlFor={`streamPaid-${index}`} className="text-xs text-gray-600 dark:text-gray-300 cursor-pointer">
                                                            Paid Only
                                                        </label>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => removeStream(index)}
                                                        className="ml-2 text-red-500 hover:text-red-700 p-1"
                                                        title="Remove stream"
                                                    >
                                                        <i className="fa-solid fa-trash"></i>
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                {courseFormData.streams.length === 0 && (
                                    <div className="space-y-4">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                                Course Fee (₹) *
                                            </label>
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                pattern="[0-9]*"
                                                value={courseFormData.price === 0 ? '' : courseFormData.price}
                                                onChange={(e) => {
                                                    const val = e.target.value.replace(/[^0-9]/g, '');
                                                    setCourseFormData(prev => ({ ...prev, price: val === '' ? 0 : parseInt(val, 10) }));
                                                }}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                                placeholder="e.g. 25000"
                                                required={courseFormData.streams.length === 0}
                                            />
                                        </div>
                                        <div className="flex items-center">
                                            <input
                                                type="checkbox"
                                                id="coursePaidOnly"
                                                checked={courseFormData.isPaidOnly}
                                                onChange={(e) => setCourseFormData(prev => ({ ...prev, isPaidOnly: e.target.checked }))}
                                                className="w-4 h-4 text-[#0E1A3D] border-gray-300 rounded focus:ring-[#0E1A3D]"
                                            />
                                            <label htmlFor="coursePaidOnly" className="ml-2 text-sm text-gray-700 dark:text-gray-300">
                                                Paid Only (No Free/Scholarship admission)
                                            </label>
                                        </div>
                                    </div>
                                )}
                                <div className="flex items-center">
                                    <input
                                        type="checkbox"
                                        id="courseActive"
                                        checked={courseFormData.isActive}
                                        onChange={(e) => setCourseFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                                        className="w-4 h-4 text-[#0E1A3D] border-gray-300 rounded focus:ring-[#0E1A3D]"
                                    />
                                    <label htmlFor="courseActive" className="ml-2 text-sm text-gray-700 dark:text-gray-300">
                                        Active (visible in registration form)
                                    </label>
                                </div>
                                <div className="flex justify-end space-x-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowCourseForm(false);
                                            setEditingCourse(null);
                                        }}
                                        className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="px-4 py-2 bg-[#0E1A3D] text-white rounded-lg hover:bg-[#0A1430] disabled:opacity-50"
                                    >
                                        {saving ? 'Saving...' : editingCourse ? 'Update' : 'Create'}
                                    </button>
                                </div>
                            </form>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Campus Form Modal */}
            <AnimatePresence>
                {showCampusForm && selectedCollege && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4"
                        onClick={() => {
                            setShowCampusForm(false);
                            setEditingCampus(null);
                        }}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            onClick={(e) => e.stopPropagation()}
                            className="bg-white dark:bg-[#122048] rounded-lg shadow-xl max-w-md w-full p-6"
                        >
                            <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">
                                {editingCampus ? 'Edit Campus' : 'Add New Campus'}
                                <span className="text-sm font-normal text-gray-500 dark:text-gray-300 block mt-1">
                                    for {selectedCollege.name}
                                </span>
                            </h3>
                            <form onSubmit={handleCampusSubmit} className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                        Campus Name *
                                    </label>
                                    <input
                                        type="text"
                                        value={campusFormData.name}
                                        onChange={(e) => setCampusFormData(prev => ({ ...prev, name: e.target.value }))}
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#0E1A3D] focus:border-transparent dark:bg-gray-700 dark:text-white"
                                        required
                                    />
                                </div>
                                <div className="flex items-center">
                                    <input
                                        type="checkbox"
                                        id="campusActive"
                                        checked={campusFormData.isActive}
                                        onChange={(e) => setCampusFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                                        className="w-4 h-4 text-[#0E1A3D] border-gray-300 rounded focus:ring-[#0E1A3D]"
                                    />
                                    <label htmlFor="campusActive" className="ml-2 text-sm text-gray-700 dark:text-gray-300">
                                        Active (visible in registration form)
                                    </label>
                                </div>
                                <div className="flex justify-end space-x-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowCampusForm(false);
                                            setEditingCampus(null);
                                        }}
                                        className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="px-4 py-2 bg-[#0E1A3D] text-white rounded-lg hover:bg-[#0A1430] disabled:opacity-50"
                                    >
                                        {saving ? 'Saving...' : editingCampus ? 'Update' : 'Create'}
                                    </button>
                                </div>
                            </form>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Layout: Institutes on left, Courses and Campuses on right when selected */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Institutes List */}
                <div className="bg-white dark:bg-[#122048] rounded-lg shadow border border-gray-200 dark:border-gray-700">
                    <div className="p-4 border-b border-gray-200 dark:border-gray-700">
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                            Institutes ({colleges.length})
                        </h3>
                    </div>
                    <div className="divide-y divide-gray-200 dark:divide-gray-700 max-h-[600px] overflow-y-auto">
                        {colleges.length === 0 ? (
                            <div className="p-8 text-center text-gray-500 dark:text-gray-300">
                                <i className="fa-solid fa-building text-4xl mb-4"></i>
                                <p>No institutes found</p>
                                <p className="text-sm mt-2">Click "Add Institute" to create one</p>
                            </div>
                        ) : (
                            colleges.map((college) => (
                                <div
                                    key={college._id}
                                    className={`p-4 cursor-pointer transition-colors ${
                                        selectedCollege?._id === college._id
                                            ? 'bg-[#D0E9FB] dark:bg-[#122048]/20'
                                            : 'hover:bg-gray-50 dark:hover:bg-gray-700/50'
                                    }`}
                                    onClick={() => handleSelectCollege(college)}
                                >
                                    <div className="flex justify-between items-start">
                                        <div className="flex-1">
                                            <div className="flex items-center space-x-2">
                                                <h4 className="font-medium text-gray-900 dark:text-gray-100">
                                                    {college.name}
                                                </h4>
                                            </div>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={college.isActive !== false}
                                                aria-label={`${college.name}: ${college.isActive !== false ? 'Active' : 'Inactive'}`}
                                                disabled={togglingCollegeId === college._id}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleToggleCollegeActive(college);
                                                }}
                                                className="mt-2 inline-flex items-center gap-2 disabled:opacity-60"
                                                title={college.isActive !== false ? 'Click to deactivate (hide from application form)' : 'Click to activate (show in application form)'}
                                            >
                                                <span className={`relative inline-flex h-5 w-9 flex-shrink-0 rounded-full transition-colors ${college.isActive !== false ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                                                    <span className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${college.isActive !== false ? 'translate-x-4' : ''}`} />
                                                </span>
                                                <span className={`text-xs font-medium ${college.isActive !== false ? 'text-green-700 dark:text-green-400' : 'text-gray-500 dark:text-gray-300'}`}>
                                                    {college.isActive !== false ? 'Active' : 'Inactive'}
                                                </span>
                                            </button>

                                        </div>
                                        <div className="flex space-x-2 ml-4">
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleEditCollege(college);
                                                }}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-sm font-medium text-[#004D98] dark:text-[#60A5FA] hover:bg-[#D0E9FB] dark:hover:bg-blue-900/20 rounded"
                                                title="Edit"
                                            >
                                                <i className="fa-solid fa-pen-to-square" aria-hidden="true"></i>
                                                Edit
                                            </button>
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleDeleteCollege(college._id);
                                                }}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                                                title="Delete"
                                            >
                                                <i className="fa-solid fa-trash" aria-hidden="true"></i>
                                                Delete
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Courses List */}
                <div className="bg-white dark:bg-[#122048] rounded-lg shadow border border-gray-200 dark:border-gray-700">
                    <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex justify-between items-center">
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                            Courses {selectedCollege ? `(${courses.length})` : ''}
                        </h3>
                        {selectedCollege && (
                            <button
                                onClick={() => {
                                    setShowCourseForm(true);
                                    setEditingCourse(null);
                                    setCourseFormData({ courseName: '', category: '', admissionLevel: '', sessions: [], semesters: '', durationYears: '', seatType: 'UNLIMITED', seatLimit: '', streams: [], isActive: true });
                                    setNewStream('');
                                    setNewSession('');
                                }}
                                className="px-3 py-1.5 bg-[#0E1A3D] text-white text-sm rounded-lg hover:bg-[#0A1430] transition-colors"
                            >
                                <i className="fa-solid fa-plus mr-1"></i>
                                Add Course
                            </button>
                        )}
                    </div>
                    <div className="divide-y divide-gray-200 dark:divide-gray-700 max-h-[600px] overflow-y-auto">
                        {!selectedCollege ? (
                            <div className="p-8 text-center text-gray-500 dark:text-gray-300">
                                <i className="fa-solid fa-book text-4xl mb-4"></i>
                                <p>Select an institute to view courses</p>
                            </div>
                        ) : courses.length === 0 ? (
                            <div className="p-8 text-center text-gray-500 dark:text-gray-300">
                                <i className="fa-solid fa-book text-4xl mb-4"></i>
                                <p>No courses found for {selectedCollege.name}</p>
                                <p className="text-sm mt-2">Click "Add Course" to create one</p>
                            </div>
                        ) : (
                            courses.map((course) => (
                                <div key={course._id} className="p-4">
                                    <div className="flex justify-between items-start">
                                        <div className="flex-1">
                                            <div className="flex items-center space-x-2">
                                                <h4 className="font-medium text-gray-900 dark:text-gray-100">
                                                    {course.courseName}
                                                </h4>
                                                <span className={`px-2 py-0.5 text-xs font-medium rounded ${course.category ? 'bg-purple-100 dark:bg-purple-900/40 text-purple-800 dark:text-purple-200' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300'}`}>
                                                    {course.category || 'No category'}
                                                </span>
                                            </div>
                                            {course.category === 'BOARD' && course.sessions?.length > 0 && (
                                                <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                                                    Sessions: {course.sessions.join(', ')}
                                                </p>
                                            )}
                                            {course.category === 'UNIVERSITY' && course.semesters && (
                                                <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                                                    Semesters: {course.semesters}
                                                </p>
                                            )}
                                            <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                                                Level: {ADMISSION_LEVELS.find((l) => l.value === course.admissionLevel)?.label || 'Not set'}
                                                {' · '}
                                                Duration: {course.durationYears ? `${course.durationYears} year${course.durationYears > 1 ? 's' : ''}` : 'Not set'}
                                                {' · '}
                                                Seats: {course.seatType === 'LIMITED' ? `${course.seatLimit} per batch` : 'Unlimited'}
                                            </p>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={course.isActive !== false}
                                                aria-label={`${course.courseName}: ${course.isActive !== false ? 'Active' : 'Inactive'}`}
                                                disabled={togglingCourseId === course._id}
                                                onClick={() => handleToggleCourseActive(course)}
                                                className="mt-2 inline-flex items-center gap-2 disabled:opacity-60"
                                                title={course.isActive !== false ? 'Click to deactivate (hide from application form)' : 'Click to activate (show in application form)'}
                                            >
                                                <span className={`relative inline-flex h-5 w-9 flex-shrink-0 rounded-full transition-colors ${course.isActive !== false ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                                                    <span className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${course.isActive !== false ? 'translate-x-4' : ''}`} />
                                                </span>
                                                <span className={`text-xs font-medium ${course.isActive !== false ? 'text-green-700 dark:text-green-400' : 'text-gray-500 dark:text-gray-300'}`}>
                                                    {course.isActive !== false ? 'Active' : 'Inactive'}
                                                </span>
                                            </button>
                                            {course.courseCode && (
                                                <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                                                    Code: {course.courseCode}
                                                </p>
                                            )}
                                            {course.streams && course.streams.length > 0 && (
                                                <div className="mt-2 flex flex-wrap gap-1">
                                                    {course.streams.map((stream, index) => (
                                                        <span
                                                            key={index}
                                                            className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-xs rounded"
                                                        >
                                                            {stream.name || stream}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                            <p className="text-sm font-semibold text-green-700 dark:text-green-400 mt-1">
                                                ₹{(course.price || 0).toLocaleString('en-IN')}
                                            </p>
                                        </div>
                                        <div className="flex space-x-2 ml-4">
                                            <button
                                                onClick={() => handleEditCourse(course)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-sm font-medium text-[#004D98] dark:text-[#60A5FA] hover:bg-[#D0E9FB] dark:hover:bg-blue-900/20 rounded"
                                                title="Edit"
                                            >
                                                <i className="fa-solid fa-pen-to-square" aria-hidden="true"></i>
                                                Edit
                                            </button>
                                            <button
                                                onClick={() => handleDeleteCourse(course._id)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                                                title="Delete"
                                            >
                                                <i className="fa-solid fa-trash" aria-hidden="true"></i>
                                                Delete
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Campuses List */}
                <div className="bg-white dark:bg-[#122048] rounded-lg shadow border border-gray-200 dark:border-gray-700">
                    <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex justify-between items-center">
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                            Campuses {selectedCollege ? `(${campuses.length})` : ''}
                        </h3>
                        {selectedCollege && (
                            <button
                                onClick={() => {
                                    setShowCampusForm(true);
                                    setEditingCampus(null);
                                    setCampusFormData({ name: '', isActive: true });
                                }}
                                className="px-3 py-1.5 bg-[#004D98] text-white text-sm rounded-lg hover:bg-[#003B75] transition-colors"
                            >
                                <i className="fa-solid fa-plus mr-1"></i>
                                Add Campus
                            </button>
                        )}
                    </div>
                    <div className="divide-y divide-gray-200 dark:divide-gray-700 max-h-[600px] overflow-y-auto">
                        {!selectedCollege ? (
                            <div className="p-8 text-center text-gray-500 dark:text-gray-300">
                                <i className="fa-solid fa-building text-4xl mb-4"></i>
                                <p>Select an institute to view campuses</p>
                            </div>
                        ) : campuses.length === 0 ? (
                            <div className="p-8 text-center text-gray-500 dark:text-gray-300">
                                <i className="fa-solid fa-building text-4xl mb-4"></i>
                                <p>No campuses found for {selectedCollege.name}</p>
                                <p className="text-sm mt-2">Click "Add Campus" to create one</p>
                            </div>
                        ) : (
                            campuses.map((campus) => (
                                <div key={campus._id} className="p-4">
                                    <div className="flex justify-between items-start">
                                        <div className="flex-1">
                                            <div className="flex items-center space-x-2">
                                                <h4 className="font-medium text-gray-900 dark:text-gray-100">
                                                    {campus.name}
                                                </h4>
                                                {campus.isActive ? (
                                                    <span className="px-2 py-0.5 bg-green-100 dark:bg-green-900 text-green-800 dark:text-green-200 text-xs rounded-full">
                                                        Active
                                                    </span>
                                                ) : (
                                                    <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200 text-xs rounded-full">
                                                        Inactive
                                                    </span>
                                                )}
                                            </div>
                                            {campus.code && (
                                                <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                                                    Code: {campus.code}
                                                </p>
                                            )}
                                            {campus.description && (
                                                <p className="text-sm text-gray-500 dark:text-gray-300 mt-1">
                                                    {campus.description}
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex space-x-2 ml-4">
                                            <button
                                                onClick={() => handleEditCampus(campus)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-sm font-medium text-[#004D98] dark:text-[#60A5FA] hover:bg-[#D0E9FB] dark:hover:bg-blue-900/20 rounded"
                                                title="Edit"
                                            >
                                                <i className="fa-solid fa-pen-to-square" aria-hidden="true"></i>
                                                Edit
                                            </button>
                                            <button
                                                onClick={() => handleDeleteCampus(campus._id)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                                                title="Delete"
                                            >
                                                <i className="fa-solid fa-trash" aria-hidden="true"></i>
                                                Delete
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default InstituteCourseManagement;

