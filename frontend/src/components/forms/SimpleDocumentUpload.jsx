import { useState, useRef, useEffect } from 'react';
import { CloudArrowUpIcon, DocumentIcon, XMarkIcon, InformationCircleIcon } from '@heroicons/react/24/outline';
import api from '../../utils/api';
import { requiredQualifications, QUALIFICATION_DOCUMENTS } from '../../utils/qualifications';

const SimpleDocumentUpload = ({ onDocumentsChange, initialDocuments = {}, isRequired = true, disabled = false, admissionType = 'paid', category = 'General', admissionLevel, hasDisability = false, isExServiceman = false }) => {
    const [documents, setDocuments] = useState(initialDocuments);
    const [uploading, setUploading] = useState({});
    const [dragActive, setDragActive] = useState({});
    const [documentRequirements, setDocumentRequirements] = useState(null);
    const [loading, setLoading] = useState(true);
    const fileInputRefs = useRef({});

    useEffect(() => {
        fetchDocumentRequirements();
    }, []);

    const fetchDocumentRequirements = async () => {
        try {
            const response = await api.get('/api/student-application/document-requirements');
            if (response.data?.success) {
                setDocumentRequirements(response.data.data);
            }
        } catch (error) {
            console.error('Error fetching document requirements:', error);
        } finally {
            setLoading(false);
        }
    };

    const getDocumentTypes = () => {
        let allDocs = [];
        if (documentRequirements) {
            allDocs = [
                ...documentRequirements.requirements.required.map(doc => ({ ...doc, isRequired: true })),
                ...documentRequirements.requirements.optional.map(doc => ({ ...doc, isRequired: false }))
            ];
        } else {
            allDocs = [...mockDocumentTypes];
        }

        // Apply dynamic rules based on admissionType and category
        const baseRequired = ['passport_photo', 'aadhar_card'];
        let requiredForThisStudent = [...baseRequired];

        // Previous qualifications the course needs: one upload per level. Until one is uploaded every
        // slot of that level shows as required; after that only the uploaded one does.
        const eitherNote = {};
        requiredQualifications(admissionLevel).forEach((level) => {
            const keys = QUALIFICATION_DOCUMENTS[level] || [];
            const uploaded = keys.filter((k) => documents[k]);
            requiredForThisStudent.push(...(uploaded.length ? uploaded : keys));
            if (keys.length > 1) keys.forEach((k) => { eitherNote[k] = 'Upload either the marksheet or the certificate (or both).'; });
        });
        // Certificates for what the student declared in Personal Information
        if (hasDisability) requiredForThisStudent.push('disability_certificate');
        if (isExServiceman) requiredForThisStudent.push('ex_serviceman_certificate');

        if (admissionType === 'free') {
            if (['SC', 'ST'].includes(category)) {
                requiredForThisStudent.push('caste_certificate', 'income_certificate', 'resident_certificate');
            } else if (['General', 'OBC'].includes(category)) {
                requiredForThisStudent.push('caste_certificate', 'income_certificate', 'resident_certificate');
                // The actual requirement for Kisan is handled dynamically in the map below
            }
        }

        // Filter docs and set isRequired
        return allDocs.map(doc => {
            let isReq = requiredForThisStudent.includes(doc.id) || requiredForThisStudent.includes(doc.key);

            // Special logic for PM/CM Kisan "either or" requirement
            if ((doc.id === 'pm_kisan' || doc.id === 'cm_kisan') && admissionType === 'free' && ['General', 'OBC'].includes(category)) {
                const hasPM = !!documents['pm_kisan'];
                const hasCM = !!documents['cm_kisan'];
                
                if (!hasPM && !hasCM) {
                    // If neither is uploaded, both appear required to prompt the user
                    isReq = true;
                } else if (hasPM && !hasCM) {
                    // If PM is uploaded, PM is required, CM is not
                    isReq = doc.id === 'pm_kisan';
                } else if (hasCM && !hasPM) {
                    // If CM is uploaded, CM is required, PM is not
                    isReq = doc.id === 'cm_kisan';
                } else {
                    // Both uploaded (unlikely but possible), mark both as required
                    isReq = true;
                }

                // Add a note to clarify
                if (!doc.validation) doc.validation = {};
                doc.validation.note = "Upload EITHER PM Kisan OR CM Kisan certificate.";
            }

            const key = doc.id || doc.key;
            if (eitherNote[key] && isReq) {
                return { ...doc, isRequired: isReq, validation: { ...(doc.validation || {}), note: eitherNote[key] } };
            }
            return { ...doc, isRequired: isReq };
        }).filter(doc => {
            const docIdentifier = doc.id || doc.key;
            // Shown only when the student said Yes in Personal Information
            if (docIdentifier === 'disability_certificate' && !hasDisability && !documents[docIdentifier]) return false;
            if (docIdentifier === 'ex_serviceman_certificate' && !isExServiceman && !documents[docIdentifier]) return false;
            // PM/CM Kisan are registration numbers entered on the form, not uploads
            if (['pm_kisan', 'cm_kisan', 'pm_kisan_enrollment', 'cm_kisan_enrollment'].includes(docIdentifier)) {
                return false;
            }
            return true;
        });
    };

    const mockDocumentTypes = [
        {
            id: 'passport_photo',
            name: 'Passport Photo',
            description: 'Recent passport size photograph',
            isRequired: true,
            allowedFormats: ['jpg', 'jpeg', 'png'],
            maxSize: '10MB',
            instructions: 'Photo should be clear and recent'
        },
        {
            id: 'aadhar_card',
            name: 'Aadhar Card',
            description: 'Front and back of Aadhar card',
            isRequired: true,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Both sides of the card'
        },
        {
            id: 'caste_certificate',
            name: 'Caste Certificate',
            description: 'Caste certificate for reservation',
            isRequired: false, // will be dynamic
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Caste certificate not older than 5 years'
        },
        {
            id: 'income_certificate',
            name: 'Income Certificate',
            description: 'Family income certificate',
            isRequired: false, // will be dynamic
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Income certificate not older than 1 year'
        },
        {
            id: 'marksheet_10th',
            name: '10th Marksheet',
            description: 'Class 10th marksheet',
            isRequired: true,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'All pages of marksheet'
        },
        {
            id: 'resident_certificate',
            name: 'Resident Certificate',
            description: 'Resident/Domicile certificate',
            isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Certificate of residence/domicile'
        },
        {
            id: 'transfer_certificate',
            name: 'Transfer Certificate',
            description: 'Transfer certificate from previous institution',
            isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'If available'
        },
        {
            id: 'twelfth_marksheet',
            name: '+2 Marksheet',
            description: '12th standard marksheet (optional)',
            isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Upload if you have completed 12th standard'
        },
        {
            id: 'twelfth_certificate',
            name: '+2 Certificate',
            description: '12th standard certificate (optional)',
            isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Upload if you have completed 12th standard'
        },
        {
            id: 'graduation_marksheet',
            name: 'Graduation Marksheet',
            description: 'Graduation marksheet (optional)',
            isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Upload if you have completed graduation'
        },
        {
            id: 'graduation_certificate',
            name: 'Graduation Certificate',
            description: 'Graduation certificate (optional)',
            isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Upload if you have completed graduation'
        },
        ...[
            ['previous_class_marksheet', 'Previous Class Marksheet / Certificate', 'Last class passed before Class 10'],
            ['pg_marksheet', "Master's Marksheet", "Master's degree marksheet"],
            ['pg_certificate', "Master's Certificate", "Master's degree certificate"],
            ['higher_qualification_certificate', 'Higher Qualification Certificate', "Qualification after the Master's degree"],
            ['disability_certificate', 'Disability Certificate', 'UDID card or disability certificate'],
            ['ex_serviceman_certificate', 'Ex-Serviceman Certificate', 'Discharge certificate, PPO or ex-serviceman ID card'],
        ].map(([id, name, description]) => ({
            id, name, description, isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'], maxSize: '10MB', instructions: description,
        })),
        {
            id: 'pm_kisan',
            name: 'PM Kisan Enrollment',
            description: 'PM Kisan enrollment certificate (for OBC/General free education)',
            isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Mandatory for Free Education'
        },
        {
            id: 'cm_kisan',
            name: 'CM Kisan Enrollment',
            description: 'CM Kisan enrollment certificate (for OBC/General free education)',
            isRequired: false,
            allowedFormats: ['jpg', 'jpeg', 'png', 'pdf'],
            maxSize: '10MB',
            instructions: 'Mandatory for Free Education'
        }
    ];

    const handleFileUpload = async (documentType, file) => {
        if (!file) return;

        const docTypes = getDocumentTypes().length > 0 ? getDocumentTypes() : mockDocumentTypes;
        const docType = docTypes.find(doc => doc.id === documentType || doc.key === documentType);
        if (!docType) return;

        const fileExtension = file.name.split('.').pop().toLowerCase();
        
        // Special validation for PDFs: must be < 5MB
        if (fileExtension === 'pdf' && file.size > 5 * 1024 * 1024) {
            alert('PDF files must be under 5MB in size. Please compress your PDF before uploading.');
            return;
        }

        const fileSizeMB = file.size / (1024 * 1024);
        const maxSizeMB = docType.maxSize ? parseFloat(docType.maxSize) : parseFloat(docType.maxSize || '10');

        if (fileSizeMB > maxSizeMB) {
            alert(`File size must be less than ${docType.maxSize || '10MB'}`);
            return;
        }

        if (!docType.allowedFormats.includes(fileExtension)) {
            alert(`File format must be one of: ${docType.allowedFormats.join(', ')}`);
            return;
        }

        setUploading(prev => ({ ...prev, [documentType]: true }));

        try {
            const formData = new FormData();
            formData.append('files', file);
            formData.append('documentType', documentType);

            // Use original upload endpoint
            const response = await api.post('/api/files/upload-multiple', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
                timeout: 30000, // 30 second timeout
                onUploadProgress: (progressEvent) => {
                    const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
                    console.log(`📤 Upload progress: ${percentCompleted}%`);
                }
            });

            const uploaded = Array.isArray(response.data.data) ? response.data.data[0] : response.data.data;

            const fileObject = {
                documentType,
                name: uploaded?.originalName || file.name,
                fileName: uploaded?.originalName || file.name,
                size: uploaded?.fileSize || file.size,
                fileSize: uploaded?.fileSize || file.size,
                type: uploaded?.mimeType || file.type,
                mimeType: uploaded?.mimeType || file.type,
                uploadedAt: new Date().toISOString(),
                status: 'PENDING', // Valid enum: PENDING, APPROVED, REJECTED
                downloadUrl: uploaded?.downloadUrl || uploaded?.filePath,
                url: uploaded?.downloadUrl || uploaded?.filePath,
                filePath: uploaded?.downloadUrl || uploaded?.filePath,
                cloudinaryPublicId: uploaded?.cloudinaryPublicId,
                public_id: uploaded?.cloudinaryPublicId,
            };

            setDocuments(prev => {
                const newDocs = {
                    ...prev,
                    [documentType]: fileObject
                };

                console.log(`📄 Document uploaded: ${documentType}`, fileObject);
                console.log('📄 Updated documents state:', newDocs);
                console.log('📄 Document count:', Object.keys(newDocs).length);

                // Notify parent with the updated documents
                onDocumentsChange(newDocs);

                return newDocs;
            });

        } catch (error) {
            console.error('Upload error:', error);
            alert(`Upload failed: ${error.response?.data?.message || 'Please try again'}`);
        } finally {
            setUploading(prev => ({ ...prev, [documentType]: false }));
        }
    };

    const handleFileRemove = (documentType) => {
        setDocuments(prev => {
            const newDocs = { ...prev };
            delete newDocs[documentType];

            // Notify parent with the updated documents
            onDocumentsChange(newDocs);

            return newDocs;
        });
    };

    const handleDrag = (e, documentType) => {
        e.preventDefault();
        e.stopPropagation();
    };

    const handleDragIn = (e, documentType) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(prev => ({ ...prev, [documentType]: true }));
    };

    const handleDragOut = (e, documentType) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(prev => ({ ...prev, [documentType]: false }));
    };

    const handleDrop = (e, documentType) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(prev => ({ ...prev, [documentType]: false }));

        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleFileUpload(documentType, e.dataTransfer.files[0]);
        }
    };

    const handleFileInputChange = (e, documentType) => {
        if (e.target.files && e.target.files[0]) {
            handleFileUpload(documentType, e.target.files[0]);
        }
    };

    const getStatusColor = (status) => {
        switch (status) {
            case 'uploaded': return 'text-green-600 bg-green-100 dark:bg-green-900/20';
            case 'uploading': return 'text-[#004D98] bg-blue-100 dark:bg-blue-900/20';
            case 'error': return 'text-red-600 bg-red-100 dark:bg-red-900/20';
            default: return 'text-gray-600 bg-gray-100 dark:bg-gray-700';
        }
    };

    const getStatusIcon = (status) => {
        switch (status) {
            case 'uploaded': return <DocumentIcon className="w-4 h-4" />;
            case 'uploading': return <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[#004D98]" />;
            case 'error': return <XMarkIcon className="w-4 h-4" />;
            default: return <CloudArrowUpIcon className="w-4 h-4" />;
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center p-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#004D98]"></div>
            </div>
        );
    }

    // Render uploaded documents section (always show if there are any)
    const renderUploadedDocuments = () => {
        const hasUploadedDocuments = Object.keys(documents).length > 0;

        if (!hasUploadedDocuments) return null;

        return (
            <div className="space-y-4 mb-8">
                <div className="text-center mb-4">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Uploaded Documents</h3>
                    <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                        Documents successfully uploaded ({Object.keys(documents).length})
                    </p>
                </div>

                <div className="space-y-3">
                    {Object.entries(documents).map(([docId, doc]) => {
                        const docTypes = getDocumentTypes().length > 0 ? getDocumentTypes() : mockDocumentTypes;
                        const docType = docTypes.find(dt => (dt.id || dt.key) === docId);
                        const docName = docType?.name || docType?.label || docId.replace(/_/g, ' ').toUpperCase();
                        const fileName = doc.name || doc.fileName;
                        const fileSize = (doc.size / 1024).toFixed(1);

                        return (
                            <div key={docId} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-[#122048] rounded-lg border border-gray-200 dark:border-gray-700">
                                <div className="flex items-center space-x-3">
                                    <DocumentIcon className="w-5 h-5 text-green-600 dark:text-green-400" />
                                    <div>
                                        <p className="text-sm font-medium text-gray-900 dark:text-white">{docName}</p>
                                        <p className="text-xs text-gray-500 dark:text-gray-300">{fileSize} KB</p>
                                    </div>
                                </div>
                                <div className="flex items-center space-x-3">
                                    <a
                                        href={doc.downloadUrl || doc.filePath || '#'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[#004D98] dark:text-[#60A5FA] hover:text-blue-800 dark:hover:text-blue-300 text-sm font-medium underline"
                                    >
                                        {fileName}
                                    </a>
                                    <button
                                        onClick={() => handleFileRemove(docId)}
                                        className="text-red-600 hover:text-red-800 text-sm font-medium"
                                        title="Remove document"
                                    >
                                        Remove
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-6">
            {/* Show uploaded documents section */}
            {renderUploadedDocuments()}

            <div className="text-center mb-8">
                <h3 className="text-2xl font-bold text-gray-900 dark:text-white">Document Upload</h3>
                <p className="text-gray-600 dark:text-gray-300 mt-2">
                    Upload all required documents for your application. Please ensure documents are clear and valid.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {getDocumentTypes().map((docType) => {
                    const docId = docType.id || docType.key;
                    const document = documents[docId];
                    const status = document?.status || 'pending';
                    const isUploading = uploading[docId];

                    return (
                        <div key={docId} className={`border rounded-lg p-4 ${document ? 'border-green-300 bg-green-50 dark:bg-green-900/10 dark:border-green-700' : 'border-gray-200 dark:border-gray-700'
                            }`}>
                            <div className="flex items-start justify-between mb-3">
                                <div className="flex-1">
                                    <div className="flex items-center justify-between">
                                        <h4 className="font-medium text-gray-900 dark:text-white">
                                            {docType.name || docType.label}
                                            {(docType.isRequired || docType.required) && (
                                                <span className="text-red-500 ml-1">*</span>
                                            )}
                                        </h4>
                                        {document ? (
                                            <span className="text-xs px-2 py-1 bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400 rounded-full">
                                                ✓ Uploaded
                                            </span>
                                        ) : (
                                            <span className="text-xs px-2 py-1 bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300 rounded-full">
                                                Not Uploaded
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                                        {docType.description}
                                    </p>
                                    <p className="text-xs text-gray-500 dark:text-gray-300 mt-1">
                                        {docType.allowedFormats.join(', ').toUpperCase()} up to {docType.maxSize || '10MB'}
                                    </p>
                                    {docType.validation?.note && (
                                        <div className="flex items-center space-x-1 mt-1">
                                            <InformationCircleIcon className="h-4 w-4 text-blue-500" />
                                            <p className="text-xs text-[#004D98]">{docType.validation.note}</p>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {document ? (
                                <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-[#122048] rounded-lg">
                                    <div className="flex items-center space-x-3">
                                        <div className={`p-2 rounded-full ${getStatusColor(status)}`}>
                                            {getStatusIcon(status)}
                                        </div>
                                        <div>
                                            <p className="text-sm font-medium text-gray-900 dark:text-white">
                                                {document.name}
                                            </p>
                                            <p className="text-xs text-gray-500 dark:text-gray-300">
                                                {(document.size / 1024).toFixed(1)} KB
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleFileRemove(docId)}
                                        disabled={disabled || isUploading}
                                        className="text-red-600 hover:text-red-800 disabled:opacity-50"
                                    >
                                        <XMarkIcon className="w-4 h-4" />
                                    </button>
                                </div>
                            ) : (
                                <div
                                    className={`border-2 border-dashed rounded-lg p-4 text-center transition-colors ${dragActive[docId]
                                        ? 'border-blue-400 bg-[#D0E9FB] dark:bg-blue-900/20'
                                        : 'border-gray-300 dark:border-gray-600'
                                        }`}
                                    onDragEnter={(e) => handleDragIn(e, docId)}
                                    onDragLeave={(e) => handleDragOut(e, docId)}
                                    onDragOver={(e) => handleDrag(e, docId)}
                                    onDrop={(e) => handleDrop(e, docId)}
                                >
                                    <input
                                        ref={(el) => fileInputRefs.current[docId] = el}
                                        type="file"
                                        accept={docType.allowedFormats.map(f => `.${f}`).join(',')}
                                        onChange={(e) => handleFileInputChange(e, docId)}
                                        className="hidden"
                                        id={`file-${docId}`}
                                        disabled={disabled || isUploading}
                                    />
                                    <label
                                        htmlFor={`file-${docId}`}
                                        className="cursor-pointer block"
                                    >
                                        <div className="flex flex-col items-center">
                                            <CloudArrowUpIcon className={`w-8 h-8 mb-2 ${dragActive[docId] ? 'text-blue-500' : 'text-gray-400 dark:text-gray-300'
                                                }`} />
                                            <p className={`text-sm ${dragActive[docId]
                                                ? 'text-[#004D98] dark:text-[#60A5FA]'
                                                : 'text-gray-600 dark:text-gray-300'
                                                }`}>
                                                {dragActive[docId]
                                                    ? 'Drop file here'
                                                    : 'Click to upload or drag and drop'
                                                }
                                            </p>
                                            <p className="text-xs text-gray-500 dark:text-gray-300 mt-1">
                                                {docType.allowedFormats.join(', ').toUpperCase()} up to {docType.maxSize}
                                            </p>
                                        </div>
                                    </label>
                                </div>
                            )}

                            {docType.instructions && (
                                <p className="text-xs text-[#004D98] dark:text-[#60A5FA] mt-2">
                                    💡 {docType.instructions}
                                </p>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default SimpleDocumentUpload;
