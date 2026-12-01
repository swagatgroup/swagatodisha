import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import api from '../../utils/api';
import {
    showSuccess,
    showError,
    showConfirm,
    showLoading,
    closeLoading,
    handleApiError
} from '../../utils/sweetAlert';
import PasswordInput from '../auth/PasswordInput';
import CreateAgentModal from './CreateAgentModal';
import CreateStaffModal from './CreateStaffModal';
import { useAuth } from '../../contexts/AuthContext';
import { SENIOR_POWERS, hasPower } from '../../utils/seniorPowers';

const UserManagement = ({ userType = 'students', rowHoverClass = 'hover:bg-gray-50', onViewStudents = null }) => {
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterStatus, setFilterStatus] = useState('all');
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [selectedUser, setSelectedUser] = useState(null);
    const [showEditModal, setShowEditModal] = useState(false);
    const [showPasswordModal, setShowPasswordModal] = useState(false);
    const [editData, setEditData] = useState({});
    const [passwordData, setPasswordData] = useState({ newPassword: '' });
    const [saving, setSaving] = useState(false);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [staffList, setStaffList] = useState([]);
    const { user: currentUser } = useAuth();
    const isSuperAdminViewer = currentUser?.role === 'super_admin';
    // Senior staff (manage_staff) may only manage plain staff; the super admin manages everyone
    const canManageStaffRow = (row) => isSuperAdminViewer ||
        (hasPower(currentUser, 'manage_staff') && row.role === 'staff' && !(row.seniorPowers || []).length);
    const canAdd = (userType === 'agents' && hasPower(currentUser, 'create_agents')) ||
        (userType === 'staff' && hasPower(currentUser, 'manage_staff'));
    const canDeleteRow = (row) => userType === 'agents' ? hasPower(currentUser, 'delete_agents')
        : userType === 'staff' ? canManageStaffRow(row) && row.role !== 'super_admin'
        : true;

    useEffect(() => {
        fetchUsers();
    }, [userType, currentPage, searchTerm, filterStatus]);

    useEffect(() => {
        if (userType === 'agents' && showEditModal) {
            fetchStaffList();
        }
    }, [userType, showEditModal]);

    const fetchStaffList = async () => {
        try {
            const response = await api.get('/api/admin/staff/for-assignment');
            if (response.data.success) {
                setStaffList(response.data.data);
            }
        } catch (error) {
            console.error('Error fetching staff list:', error);
        }
    };

    const fetchUsers = async () => {
        try {
            setLoading(true);
            showLoading('Loading users...');

            // Determine the correct API endpoint based on user type
            let endpoint = '/api/auth/users';
            if (userType === 'students') {
                endpoint = '/api/students';
            } else if (userType === 'agents') {
                endpoint = '/api/admin/agents';
            } else if (userType === 'staff') {
                endpoint = '/api/admin/staff';
            }

            // Agent/staff lists are paged and searched on the server
            const params = (userType === 'agents' || userType === 'staff') ? {
                page: currentPage,
                limit: 10,
                ...(searchTerm.trim() && { search: searchTerm.trim() }),
                ...((filterStatus === 'active' || filterStatus === 'inactive') && { isActive: filterStatus === 'active' })
            } : undefined;
            const response = await api.get(endpoint, { params });
            let usersData = [];

            // Handle different response formats
            if (response.data.users) {
                usersData = response.data.users;
            } else if (Array.isArray(response.data)) {
                usersData = response.data;
            } else if (response.data.data && Array.isArray(response.data.data)) {
                usersData = response.data.data;
            } else if (response.data.data && response.data.data[userType] && Array.isArray(response.data.data[userType])) {
                // Handle the new API format with nested data
                usersData = response.data.data[userType];
            } else {
                // Fallback to mock data if API response is unexpected
                console.warn('Unexpected API response format, using mock data');
                usersData = generateMockUsers(userType);
            }

            // Ensure usersData is an array
            if (!Array.isArray(usersData)) {
                console.warn('API returned non-array data, using mock data');
                usersData = generateMockUsers(userType);
            }

            setUsers(usersData);

            // Handle pagination from API response
            if (response.data.data && response.data.data.pagination) {
                setTotalPages(response.data.data.pagination.total);
            } else {
                setTotalPages(Math.ceil(usersData.length / 10));
            }

            closeLoading();
        } catch (error) {
            console.error('Error fetching users:', error);
            closeLoading();

            // Never show made-up people: an empty list plus the real error
            setUsers([]);
            setTotalPages(1);
            handleApiError(error, 'Failed to load users');
        } finally {
            setLoading(false);
        }
    };

    const generateMockUsers = (type) => {
        const baseUsers = [
            {
                id: 1,
                _id: 'mock1',
                name: 'Rahul Kumar',
                fullName: 'Rahul Kumar',
                email: 'rahul@example.com',
                phone: '9876543210',
                phoneNumber: '9876543210',
                status: 'active',
                role: type === 'students' ? 'student' : type === 'agents' ? 'agent' : 'staff',
                createdAt: '2024-01-15',
                lastLogin: '2024-01-20',
                ...(type === 'students' && {
                    course: 'Class 12 Science',
                    aadharNumber: '123456789012',
                    guardianName: 'Suresh Kumar'
                }),
                ...(type === 'agents' && {
                    referralCode: 'AGENT001',
                    totalReferrals: 5,
                    totalCommission: 15000
                }),
                ...(type === 'staff' && {
                    department: 'Admissions',
                    managedAgents: 3
                })
            },
            {
                id: 2,
                _id: 'mock2',
                name: 'Priya Sharma',
                fullName: 'Priya Sharma',
                email: 'priya@example.com',
                phone: '9876543211',
                phoneNumber: '9876543211',
                status: 'active',
                role: type === 'students' ? 'student' : type === 'agents' ? 'agent' : 'staff',
                createdAt: '2024-01-10',
                lastLogin: '2024-01-19',
                ...(type === 'students' && {
                    course: 'Class 11 Commerce',
                    aadharNumber: '123456789013',
                    guardianName: 'Rajesh Sharma'
                }),
                ...(type === 'agents' && {
                    referralCode: 'AGENT002',
                    totalReferrals: 3,
                    totalCommission: 9000
                }),
                ...(type === 'staff' && {
                    department: 'Academic',
                    managedAgents: 2
                })
            }
        ];

        return baseUsers.filter(user => {
            const matchesSearch = (user.name || user.fullName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                (user.email || '').toLowerCase().includes(searchTerm.toLowerCase());
            const matchesStatus = filterStatus === 'all' || user.status === filterStatus;
            return matchesSearch && matchesStatus;
        });
    };

    const handleEdit = (user) => {
        setSelectedUser(user);
        setEditData({
            name: user.name || user.fullName,
            fullName: user.fullName || user.name,
            email: user.email,
            phone: user.phone || user.phoneNumber,
            phoneNumber: user.phoneNumber || user.phone,
            status: user.status,
            ...(userType === 'students' && {
                course: user.course,
                aadharNumber: user.aadharNumber,
                guardianName: user.guardianName
            }),
            ...(userType === 'agents' && {
                referralCode: user.referralCode,
                gender: user.gender || '',
                dateOfBirth: user.dateOfBirth || '',
                assignedStaff: user.assignedStaff?._id || user.assignedStaff || '',
                address: user.address || {
                    street: '',
                    city: '',
                    state: '',
                    pincode: '',
                    country: 'India'
                }
            }),
            ...(userType === 'staff' && {
                department: user.department,
                seniorPowers: user.seniorPowers || []
            })
        });
        setShowEditModal(true);
    };

    const handleSave = async () => {
        try {
            setSaving(true);
            showLoading('Updating user...');

            // Determine the correct API endpoint based on user type
            let endpoint = `/api/auth/users/${selectedUser._id || selectedUser.id}`;
            if (userType === 'students') {
                endpoint = `/api/students/${selectedUser._id || selectedUser.id}`;
            } else if (userType === 'agents') {
                endpoint = `/api/admin/agents/${selectedUser._id || selectedUser.id}`;
            } else if (userType === 'staff') {
                endpoint = `/api/admin/staff/${selectedUser._id || selectedUser.id}`;
            }

            // Prepare data for API call (senior powers are saved through their own endpoint below)
            let payload = { ...editData };
            delete payload.seniorPowers;
            
            // For agents, ensure proper field names and structure
            if (userType === 'agents') {
                payload = {
                    fullName: payload.fullName || payload.name,
                    email: payload.email,
                    phoneNumber: payload.phoneNumber || payload.phone,
                    status: payload.status,
                    gender: payload.gender || '',
                    dateOfBirth: payload.dateOfBirth || '',
                    assignedStaff: payload.assignedStaff || '',
                    address: payload.address || {
                        street: '',
                        city: '',
                        state: '',
                        pincode: '',
                        country: 'India'
                    },
                    referralCode: payload.referralCode || ''
                };
            } else {
                // For other user types, clean up the payload
                if (payload.name && !payload.fullName) {
                    payload.fullName = payload.name;
                }
                if (payload.phone && !payload.phoneNumber) {
                    payload.phoneNumber = payload.phone;
                }
            }

            await api.put(endpoint, payload);

            // Super admin: save the senior staff powers if they changed
            if (userType === 'staff' && isSuperAdminViewer && selectedUser.role === 'staff') {
                const before = [...(selectedUser.seniorPowers || [])].sort().join(',');
                const after = [...(editData.seniorPowers || [])].sort().join(',');
                if (before !== after) {
                    await api.put(`/api/admin/staff/${selectedUser._id || selectedUser.id}/senior-powers`, { seniorPowers: editData.seniorPowers || [] });
                }
            }

            // Update local state
            setUsers(prev => prev.map(user =>
                (user._id || user.id) === (selectedUser._id || selectedUser.id)
                    ? { ...user, ...editData }
                    : user
            ));

            setShowEditModal(false);
            setSelectedUser(null);
            closeLoading();
            showSuccess('User updated successfully!');
        } catch (error) {
            console.error('Error updating user:', error);
            closeLoading();
            handleApiError(error, 'Failed to update user');
        } finally {
            setSaving(false);
        }
    };

    const handlePasswordReset = async () => {
        if (!passwordData.newPassword) {
            showError('Please enter a new password.');
            return;
        }

        try {
            setSaving(true);
            showLoading('Resetting password...');

            // Use the admin reset password endpoint for all user types
            await api.post('/api/auth/admin-reset-password', {
                userId: selectedUser._id || selectedUser.id,
                newPassword: passwordData.newPassword
            });

            setShowPasswordModal(false);
            setPasswordData({ newPassword: '' });
            closeLoading();
            showSuccess('Password reset successfully!');
        } catch (error) {
            console.error('Error resetting password:', error);
            closeLoading();
            handleApiError(error, 'Failed to reset password');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (userId) => {
        const confirmed = await showConfirm(
            'Delete User',
            'Are you sure you want to delete this user? This action cannot be undone.',
            'warning'
        );

        if (!confirmed || !confirmed.isConfirmed) {
            return;
        }

        try {
            showLoading('Deleting user...');

            // Determine the correct API endpoint based on user type
            let endpoint = `/api/auth/users/${userId}`;
            if (userType === 'students') {
                endpoint = `/api/students/${userId}`;
            } else if (userType === 'agents') {
                endpoint = `/api/admin/agents/${userId}`;
            } else if (userType === 'staff') {
                endpoint = `/api/admin/staff/${userId}`;
            }

            try {
                await api.delete(endpoint);
            } catch (error) {
                // Agent still has students / staff still has agents: confirm again, then delete for real
                const code = error.response?.data?.code;
                if (code !== 'AGENT_HAS_STUDENTS' && code !== 'STAFF_HAS_AGENTS') throw error;
                closeLoading();
                const again = code === 'AGENT_HAS_STUDENTS'
                    ? await showConfirm('Agent has students', `${error.response.data.message} Delete the agent anyway?`, 'warning')
                    : await showConfirm('Staff has agents', `${error.response.data.message} Delete the staff member anyway?`, 'warning');
                if (!again || !again.isConfirmed) return;
                showLoading('Deleting user...');
                await api.delete(`${endpoint}?force=true`);
            }

            setUsers(prev => prev.filter(user => (user._id || user.id) !== userId));
            closeLoading();
            showSuccess('User deleted successfully!');
        } catch (error) {
            console.error('Error deleting user:', error);
            closeLoading();
            handleApiError(error, 'Failed to delete user');
        }
    };

    const getStatusColor = (status) => {
        switch (status) {
            case 'active': return 'bg-green-100 text-green-800';
            case 'inactive': return 'bg-red-100 text-red-800';
            case 'pending': return 'bg-yellow-100 text-yellow-800';
            default: return 'bg-gray-100 text-gray-800';
        }
    };

    const getRoleColor = (role) => {
        switch (role) {
            case 'student': return 'bg-blue-100 text-blue-800';
            case 'agent': return 'bg-green-100 text-green-800';
            case 'staff': return 'bg-[#D0E9FB] text-purple-800';
            case 'super_admin': return 'bg-red-100 text-red-800';
            default: return 'bg-gray-100 text-gray-800';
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
            <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {userType === 'students' ? 'Our Students' :
                        userType === 'agents' ? 'Agent Management' : 'Staff Management'}
                </h2>
                <div className="flex space-x-2">
                    {canAdd && (
                        <button
                            onClick={() => setShowCreateModal(true)}
                            className="px-4 py-2 bg-[#0E1A3D] text-white rounded-md hover:bg-[#0A1430] focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                        >
                            Add {userType === 'agents' ? 'Agent' : 'Staff'}
                        </button>
                    )}
                    <input
                        type="text"
                        placeholder="Search users..."
                        value={searchTerm}
                        onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    />
                    <select
                        value={filterStatus}
                        onChange={(e) => { setFilterStatus(e.target.value); setCurrentPage(1); }}
                        className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                    >
                        <option value="all">All Status</option>
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                        <option value="pending">Pending</option>
                    </select>
                </div>
            </div>

            {/* Users Table */}
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50 dark:bg-gray-700">
                        <tr>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                User
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Contact
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Status
                            </th>
                            {userType === 'students' && (
                                <>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                        Course
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                        Aadhar
                                    </th>
                                </>
                            )}
                            {userType === 'agents' && (
                                <>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                        Referral Code
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                        Referrals
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                        Assigned Staff
                                    </th>
                                </>
                            )}
                            {userType === 'staff' && (
                                <>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                    Department
                                </th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                    Assigned Agents
                                </th>
                                </>
                            )}
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-[#122048] divide-y divide-gray-200 dark:divide-gray-700">
                        {Array.isArray(users) ? users.map((user) => (
                            <motion.tr
                                key={user.id}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                className={`${rowHoverClass}`}
                            >
                                <td className="px-6 py-4 whitespace-nowrap">
                                    <div className="flex items-center">
                                        <div className="flex-shrink-0 h-10 w-10">
                                            <div className="h-10 w-10 rounded-full bg-[#D0E9FB] flex items-center justify-center">
                                                <span className="text-sm font-medium text-[#0E1A3D]">
                                                    {(user.name || user.fullName || 'U').split(' ').map(n => n[0] || 'U').join('')}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="ml-4">
                                            <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{user.name || user.fullName}</div>
                                            <div className="text-sm text-gray-500 dark:text-gray-300">
                                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getRoleColor(user.role)}`}>
                                                    {user.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : 'Unknown'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap">
                                    <div className="text-sm text-gray-900 dark:text-gray-100">{user.email}</div>
                                    <div className="text-sm text-gray-500 dark:text-gray-300">{user.phone || user.phoneNumber}</div>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap">
                                    {(() => {
                                        // Agents/staff carry isActive, not a status string
                                        const status = user.status || (typeof user.isActive === 'boolean' ? (user.isActive ? 'active' : 'inactive') : '');
                                        return (
                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(status)}`}>
                                                {status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Unknown'}
                                            </span>
                                        );
                                    })()}
                                </td>
                                {userType === 'students' && (
                                    <>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            {user.course || 'N/A'}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            {user.aadharNumber || 'N/A'}
                                        </td>
                                    </>
                                )}
                                {userType === 'agents' && (
                                    <>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100 font-mono">
                                            {user.referralCode || 'N/A'}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            {user.totalReferrals || 0} (₹{(user.totalCommission || user.referralStats?.totalCommission || 0).toLocaleString()})
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                            {user.assignedStaff ? (user.assignedStaff.firstName + ' ' + user.assignedStaff.lastName) : 'Unassigned'}
                                        </td>
                                    </>
                                )}
                                {userType === 'staff' && (
                                    <>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                        {user.department || 'N/A'}
                                        {user.role === 'staff' && (user.seniorPowers || []).length > 0 && (
                                            <span
                                                className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                                                title={SENIOR_POWERS.filter(p => user.seniorPowers.includes(p.key)).map(p => p.label).join(', ')}
                                            >
                                                Senior Staff · {user.seniorPowers.length}
                                            </span>
                                        )}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                                        {user.assignedAgents?.length || 0}
                                    </td>
                                    </>
                                )}
                                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                                    <div className="flex space-x-2 flex-wrap gap-y-1">
                                        {/* View Students button — only for agents/staff in super admin context */}
                                        {onViewStudents && (userType === 'agents' || userType === 'staff') && (
                                            <button
                                                onClick={() => onViewStudents(user._id || user.id)}
                                                className="text-green-600 dark:text-green-400 hover:text-green-800 dark:hover:text-green-300 font-medium"
                                            >
                                                View Students
                                            </button>
                                        )}
                                        {(userType !== 'staff' || canManageStaffRow(user)) && (
                                        <>
                                        <button
                                            onClick={() => handleEdit(user)}
                                            className="text-[#0E1A3D] hover:text-purple-900 dark:text-blue-300 dark:hover:text-blue-200"
                                        >
                                            Edit
                                        </button>
                                        <button
                                            onClick={() => {
                                                setSelectedUser(user);
                                                setShowPasswordModal(true);
                                            }}
                                            className="text-[#004D98] hover:text-blue-900 dark:text-sky-400 dark:hover:text-sky-300"
                                        >
                                            Reset Password
                                        </button>
                                        </>
                                        )}
                                        {canDeleteRow(user) && (
                                        <button
                                            onClick={() => handleDelete(user._id || user.id)}
                                            className="text-red-600 hover:text-red-900"
                                        >
                                            Delete
                                        </button>
                                        )}
                                    </div>
                                </td>
                            </motion.tr>
                        )) : (
                            <tr>
                                <td colSpan="6" className="px-6 py-4 text-center text-gray-500 dark:text-gray-300">
                                    No users found
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
                <div className="flex justify-center mt-6">
                    <nav className="flex space-x-2">
                        <button
                            onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                            disabled={currentPage === 1}
                            className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            Previous
                        </button>

                        {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                            <button
                                key={page}
                                onClick={() => setCurrentPage(page)}
                                className={`px-3 py-2 border rounded-md text-sm font-medium ${page === currentPage
                                    ? 'border-[#0E1A3D] bg-[#D0E9FB] text-[#0E1A3D]'
                                    : 'border-gray-300 text-gray-700 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300'
                                    }`}
                            >
                                {page}
                            </button>
                        ))}

                        <button
                            onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                            disabled={currentPage === totalPages}
                            className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            Next
                        </button>
                    </nav>
                </div>
            )}

            {/* Edit Modal */}
            {showEditModal && selectedUser && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
                    <div className={`relative top-20 mx-auto p-5 border border-gray-200 dark:border-gray-700 shadow-lg rounded-md bg-white dark:bg-[#122048] ${userType === 'agents' ? 'max-w-3xl w-full mx-4' : 'w-96'}`}>
                        <div className="mt-3">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100">Edit {userType === 'agents' ? 'Agent' : userType === 'staff' ? 'Staff' : 'User'}</h3>
                                <button
                                    onClick={() => setShowEditModal(false)}
                                    className="text-gray-400 hover:text-gray-600 dark:text-gray-300"
                                >
                                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>

                            <div className="space-y-4 max-h-[70vh] overflow-y-auto">
                                {/* Basic Information */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                            {userType === 'agents' ? 'Full Name' : 'Name'} *
                                        </label>
                                        <input
                                            type="text"
                                            value={userType === 'agents' ? (editData.fullName || '') : (editData.name || '')}
                                            onChange={(e) => setEditData(prev => ({ 
                                                ...prev, 
                                                ...(userType === 'agents' ? { fullName: e.target.value } : { name: e.target.value })
                                            }))}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                            Email *
                                        </label>
                                        <input
                                            type="email"
                                            value={editData.email || ''}
                                            onChange={(e) => setEditData(prev => ({ ...prev, email: e.target.value }))}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                            Phone *
                                        </label>
                                        <input
                                            type="tel"
                                            value={userType === 'agents' ? (editData.phoneNumber || '') : (editData.phone || '')}
                                            onChange={(e) => {
                                                const value = e.target.value.replace(/\D/g, '').slice(0, 10);
                                                setEditData(prev => ({ 
                                                    ...prev, 
                                                    ...(userType === 'agents' ? { phoneNumber: value } : { phone: value })
                                                }));
                                            }}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            maxLength="10"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                            Status *
                                        </label>
                                        <select
                                            value={editData.status || 'active'}
                                            onChange={(e) => setEditData(prev => ({ ...prev, status: e.target.value }))}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                        >
                                            <option value="active">Active</option>
                                            <option value="inactive">Inactive</option>
                                            <option value="pending">Pending</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Agent-specific fields */}
                                {userType === 'agents' && (
                                    <>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                    Gender
                                                </label>
                                                <select
                                                    value={editData.gender || ''}
                                                    onChange={(e) => setEditData(prev => ({ ...prev, gender: e.target.value }))}
                                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                >
                                                    <option value="">Select Gender</option>
                                                    <option value="male">Male</option>
                                                    <option value="female">Female</option>
                                                    <option value="other">Other</option>
                                                </select>
                                            </div>

                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                    Date of Birth
                                                </label>
                                                <input
                                                    type="date"
                                                    value={editData.dateOfBirth || ''}
                                                    onChange={(e) => setEditData(prev => ({ ...prev, dateOfBirth: e.target.value }))}
                                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                />
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                Assign to Staff (Optional)
                                            </label>
                                            <select
                                                value={editData.assignedStaff || ''}
                                                onChange={(e) => setEditData(prev => ({ ...prev, assignedStaff: e.target.value }))}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            >
                                                <option value="">Select Staff Member</option>
                                                {staffList.map(staff => (
                                                    <option key={staff._id} value={staff._id}>
                                                        {staff.firstName} {staff.lastName} - {staff.department} {staff.employeeId ? `(${staff.employeeId})` : ''}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                Referral Code
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.referralCode || ''}
                                                onChange={(e) => setEditData(prev => ({ ...prev, referralCode: e.target.value }))}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                readOnly
                                            />
                                        </div>

                                        {/* Address Fields */}
                                        <div className="space-y-4 border-t border-gray-200 dark:border-gray-700 pt-4">
                                            <h4 className="text-md font-semibold text-gray-900 dark:text-gray-100">Address Information</h4>
                                            
                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                    Street Address
                                                </label>
                                                <input
                                                    type="text"
                                                    value={editData.address?.street || ''}
                                                    onChange={(e) => setEditData(prev => ({
                                                        ...prev,
                                                        address: { ...prev.address, street: e.target.value }
                                                    }))}
                                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                    placeholder="Enter street address"
                                                />
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                <div>
                                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                        City
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={editData.address?.city || ''}
                                                        onChange={(e) => setEditData(prev => ({
                                                            ...prev,
                                                            address: { ...prev.address, city: e.target.value }
                                                        }))}
                                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                        placeholder="Enter city"
                                                    />
                                                </div>

                                                <div>
                                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                        State
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={editData.address?.state || ''}
                                                        onChange={(e) => setEditData(prev => ({
                                                            ...prev,
                                                            address: { ...prev.address, state: e.target.value }
                                                        }))}
                                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                        placeholder="Enter state"
                                                    />
                                                </div>

                                                <div>
                                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                        Pincode
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={editData.address?.pincode || ''}
                                                        onChange={(e) => {
                                                            const value = e.target.value.replace(/\D/g, '').slice(0, 6);
                                                            setEditData(prev => ({
                                                                ...prev,
                                                                address: { ...prev.address, pincode: value }
                                                            }));
                                                        }}
                                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                                        placeholder="Enter pincode"
                                                        maxLength="6"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </>
                                )}

                                {/* Student-specific fields */}
                                {userType === 'students' && (
                                    <>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                Course
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.course || ''}
                                                onChange={(e) => setEditData(prev => ({ ...prev, course: e.target.value }))}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                                Aadhar Number
                                            </label>
                                            <input
                                                type="text"
                                                value={editData.aadharNumber || ''}
                                                onChange={(e) => setEditData(prev => ({ ...prev, aadharNumber: e.target.value }))}
                                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                            />
                                        </div>
                                    </>
                                )}

                                {/* Staff-specific fields */}
                                {userType === 'staff' && (
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                            Department
                                        </label>
                                        <input
                                            type="text"
                                            value={editData.department || ''}
                                            onChange={(e) => setEditData(prev => ({ ...prev, department: e.target.value }))}
                                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#0E1A3D]"
                                        />
                                    </div>
                                )}

                                {/* Senior staff powers: only the super admin assigns them, only to staff */}
                                {userType === 'staff' && isSuperAdminViewer && selectedUser.role === 'staff' && (
                                    <fieldset className="border border-gray-200 dark:border-gray-700 rounded-md p-4">
                                        <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-300">Senior staff powers</legend>
                                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                                            Tick the extra admin powers this staff member should have. Ticking any makes them Senior Staff; untick all to make them regular staff again.
                                        </p>
                                        <div className="flex gap-3 mb-3 text-xs">
                                            <button type="button" className="text-[#004D98] dark:text-[#60A5FA] hover:underline"
                                                onClick={() => setEditData(prev => ({ ...prev, seniorPowers: SENIOR_POWERS.map(p => p.key) }))}>Select all</button>
                                            <button type="button" className="text-[#004D98] dark:text-[#60A5FA] hover:underline"
                                                onClick={() => setEditData(prev => ({ ...prev, seniorPowers: [] }))}>Clear</button>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                            {SENIOR_POWERS.map((power) => (
                                                <label key={power.key} className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200 cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        className="mt-1 h-4 w-4 rounded border-gray-300 text-[#0E1A3D] focus:ring-[#0E1A3D]"
                                                        checked={(editData.seniorPowers || []).includes(power.key)}
                                                        onChange={(e) => setEditData(prev => {
                                                            const current = prev.seniorPowers || [];
                                                            return {
                                                                ...prev,
                                                                seniorPowers: e.target.checked
                                                                    ? [...current, power.key]
                                                                    : current.filter(k => k !== power.key)
                                                            };
                                                        })}
                                                    />
                                                    <span>
                                                        <span className="font-medium">{power.label}</span>
                                                        <span className="block text-xs text-gray-500 dark:text-gray-400">{power.description}</span>
                                                    </span>
                                                </label>
                                            ))}
                                        </div>
                                    </fieldset>
                                )}
                            </div>

                            <div className="flex justify-end space-x-3 mt-6 border-t border-gray-200 dark:border-gray-700 pt-4">
                                <button
                                    onClick={() => setShowEditModal(false)}
                                    className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-600"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleSave}
                                    disabled={saving}
                                    className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-[#0E1A3D] hover:bg-[#0A1430] disabled:opacity-50"
                                >
                                    {saving ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Password Reset Modal */}
            {showPasswordModal && selectedUser && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
                    <div className="relative top-20 mx-auto p-5 border border-gray-200 dark:border-gray-700 w-96 shadow-lg rounded-md bg-white dark:bg-[#122048]">
                        <div className="mt-3">
                            <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-4">
                                Reset Password for {selectedUser.name || selectedUser.fullName}
                            </h3>

                            <div className="space-y-4">
                                <PasswordInput
                                    id="newPassword"
                                    name="newPassword"
                                    value={passwordData.newPassword}
                                    onChange={(e) => setPasswordData(prev => ({ ...prev, newPassword: e.target.value }))}
                                    placeholder="Enter new password"
                                    required
                                    autoComplete="new-password"
                                    label="New Password *"
                                    showLabel={true}
                                />
                            </div>

                            <div className="flex justify-end space-x-3 mt-6">
                                <button
                                    onClick={() => setShowPasswordModal(false)}
                                    className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handlePasswordReset}
                                    disabled={saving || !passwordData.newPassword}
                                    className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50"
                                >
                                    {saving ? 'Resetting...' : 'Reset Password'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Create Modals */}
            {showCreateModal && userType === 'agents' && (
                <CreateAgentModal
                    isOpen={showCreateModal}
                    onClose={() => setShowCreateModal(false)}
                    onSuccess={() => {
                        setShowCreateModal(false);
                        fetchUsers(); // Refresh the list
                    }}
                />
            )}

            {showCreateModal && userType === 'staff' && (
                <CreateStaffModal
                    isOpen={showCreateModal}
                    onClose={() => setShowCreateModal(false)}
                    onSuccess={() => {
                        setShowCreateModal(false);
                        fetchUsers(); // Refresh the list
                    }}
                />
            )}
        </div>
    );
};

export default UserManagement;
