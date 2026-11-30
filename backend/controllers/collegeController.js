const College = require('../models/College');
const CollegeCourse = require('../models/CollegeCourse');
const Campus = require('../models/Campus');
const { asyncHandler } = require('../middleware/errorHandler');
const { ADMISSION_LEVELS } = require('../config/qualifications');

// @desc    Get all colleges
// @route   GET /api/admin/colleges
// @access  Private
const getColleges = asyncHandler(async (req, res) => {
    const { isActive } = req.query;

    const filter = {};
    if (isActive !== undefined) {
        filter.isActive = isActive === 'true';
    }

    const colleges = await College.find(filter)
        .sort({ name: 1 })
        .populate('createdBy', 'fullName email')
        .populate('updatedBy', 'fullName email');

    res.status(200).json({
        success: true,
        count: colleges.length,
        data: colleges
    });
});

// @desc    Get single college with courses
// @route   GET /api/admin/colleges/:id
// @access  Private
const getCollege = asyncHandler(async (req, res) => {
    const college = await College.findById(req.params.id)
        .populate('createdBy', 'fullName email')
        .populate('updatedBy', 'fullName email');

    if (!college) {
        return res.status(404).json({
            success: false,
            message: 'College not found'
        });
    }

    // Get courses for this college
    const courses = await CollegeCourse.find({ college: college._id, isActive: true })
        .sort({ courseName: 1 });

    res.status(200).json({
        success: true,
        data: {
            ...college.toObject(),
            courses
        }
    });
});

// @desc    Create new college
// @route   POST /api/admin/colleges
// @access  Private (Super Admin, Staff)
const createCollege = asyncHandler(async (req, res) => {
    const { name, feeType, description, isActive } = req.body;

    // Validate name
    if (!name || !name.trim()) {
        return res.status(400).json({
            success: false,
            message: 'Institution name is required'
        });
    }

    // Check if college with same name exists (case-insensitive)
    const existingCollege = await College.findOne({
        name: { $regex: new RegExp(`^${name.trim()}$`, 'i') }
    });

    if (existingCollege) {
        return res.status(400).json({
            success: false,
            message: `A college with the name "${name.trim()}" already exists. Please use a different name.`,
            field: 'name'
        });
    }



    try {
        const collegeData = {
            name: name.trim(),
            feeType: feeType === 'Paid' ? 'Paid' : 'Free',
            description: description ? description.trim() : undefined,
            isActive: isActive !== 'false' && isActive !== false,
            createdBy: req.user._id,
            updatedBy: req.user._id
        };

        const college = await College.create(collegeData);

        await college.populate('createdBy', 'fullName email');
        await college.populate('updatedBy', 'fullName email');

        console.log('✅ College created:', college._id);

        res.status(201).json({
            success: true,
            message: 'College created successfully',
            data: college
        });
    } catch (error) {
        // Handle duplicate key errors
        if (error.code === 11000) {
            // Determine which field caused the duplicate
            const duplicateField = error.keyPattern ? Object.keys(error.keyPattern)[0] : 'unknown';
            const duplicateValue = error.keyValue ? error.keyValue[duplicateField] : null;

            let message = 'Duplicate field value entered';
            
            if (duplicateField === 'name') {
                message = `A college with the name "${duplicateValue}" already exists. Please use a different name.`;

            } else {
                message = `A college with this ${duplicateField} already exists. Please use a different value.`;
            }

            return res.status(400).json({
                success: false,
                message,
                field: duplicateField
            });
        }
        // Re-throw other errors to be handled by asyncHandler
        throw error;
    }
});

// @desc    Update college
// @route   PUT /api/admin/colleges/:id
// @access  Private (Super Admin, Staff)
const updateCollege = asyncHandler(async (req, res) => {
    let college = await College.findById(req.params.id);

    if (!college) {
        return res.status(404).json({
            success: false,
            message: 'College not found'
        });
    }

    const { name, feeType, description, isActive } = req.body;

    // Check if another college with same name exists
    if (name) {
        const existingCollege = await College.findOne({
            _id: { $ne: req.params.id },
            name: name.trim()
        });

        if (existingCollege) {
            return res.status(400).json({
                success: false,
                message: 'College with this name already exists'
            });
        }
    }

    const updateData = {
        name: name !== undefined ? name.trim() : college.name,
        description: description !== undefined ? (description.trim() || undefined) : college.description,
        isActive: isActive !== undefined ? (isActive === 'true' || isActive === true) : college.isActive,
        updatedBy: req.user._id
    };

    if (feeType !== undefined) {
        updateData.feeType = feeType === 'Paid' ? 'Paid' : 'Free';
    }

    college = await College.findByIdAndUpdate(
        req.params.id,
        updateData,
        { new: true, runValidators: true }
    ).populate('createdBy', 'fullName email')
        .populate('updatedBy', 'fullName email');

    console.log('✅ College updated:', college._id);

    res.status(200).json({
        success: true,
        message: 'College updated successfully',
        data: college
    });
});

// @desc    Delete college
// @route   DELETE /api/admin/colleges/:id
// @access  Private (Super Admin, Staff)
const deleteCollege = asyncHandler(async (req, res) => {
    const college = await College.findById(req.params.id);

    if (!college) {
        return res.status(404).json({
            success: false,
            message: 'College not found'
        });
    }

    // Check if college has courses
    const courseCount = await CollegeCourse.countDocuments({ college: college._id });
    if (courseCount > 0) {
        return res.status(400).json({
            success: false,
            message: `Cannot delete college. It has ${courseCount} course(s) associated with it. Please delete or reassign courses first.`
        });
    }

    await College.findByIdAndDelete(req.params.id);

    console.log('✅ College deleted:', req.params.id);

    res.status(200).json({
        success: true,
        message: 'College deleted successfully'
    });
});

// @desc    Get all courses for a college
// @route   GET /api/admin/colleges/:collegeId/courses
// @access  Private
const getCollegeCourses = asyncHandler(async (req, res) => {
    const { collegeId } = req.params;
    const { isActive } = req.query;

    const filter = { college: collegeId };
    if (isActive !== undefined) {
        filter.isActive = isActive === 'true';
    }

    const courses = await CollegeCourse.find(filter)
        .sort({ courseName: 1 })
        .populate('college', 'name feeType')
        .populate('createdBy', 'fullName email')
        .populate('updatedBy', 'fullName email');

    res.status(200).json({
        success: true,
        count: courses.length,
        data: courses
    });
});

// BOARD courses need at least one session; UNIVERSITY courses need a whole number of semesters (min 1).
// Returns { error } or the category fields to save (the other category's field is cleared).
const parseCourseCategory = ({ category, sessions, semesters }) => {
    if (!['BOARD', 'UNIVERSITY'].includes(category)) {
        return { error: 'Category is required (BOARD or UNIVERSITY)' };
    }
    if (category === 'BOARD') {
        const cleanSessions = [...new Set((Array.isArray(sessions) ? sessions : [])
            .map(s => String(s).trim().toUpperCase())
            .filter(Boolean))];
        if (cleanSessions.length === 0) {
            return { error: 'Add at least one session for a BOARD course' };
        }
        return { category, sessions: cleanSessions, semesters: null };
    }
    const semesterCount = Number(semesters);
    if (semesters === '' || semesters === null || !Number.isInteger(semesterCount) || semesterCount < 1) {
        return { error: 'Number of semesters must be a whole number of at least 1' };
    }
    return { category, sessions: [], semesters: semesterCount };
};

// Duration (whole years, min 1) and seats (LIMITED needs a seat count, min 1).
// Returns { error } or the fields to save.
const parseDurationAndSeats = ({ durationYears, seatType, seatLimit }) => {
    const years = Number(durationYears);
    if (durationYears === '' || durationYears === null || !Number.isInteger(years) || years < 1) {
        return { error: 'Duration must be a whole number of years (at least 1)' };
    }
    if (!['LIMITED', 'UNLIMITED'].includes(seatType)) {
        return { error: 'Seats must be LIMITED or UNLIMITED' };
    }
    if (seatType === 'UNLIMITED') {
        return { durationYears: years, seatType, seatLimit: null };
    }
    const seats = Number(seatLimit);
    if (seatLimit === '' || seatLimit === null || !Number.isInteger(seats) || seats < 1) {
        return { error: 'Number of seats must be a whole number of at least 1' };
    }
    return { durationYears: years, seatType, seatLimit: seats };
};

// @desc    Create course for a college
// @route   POST /api/admin/colleges/:collegeId/courses
// @access  Private (Super Admin, Staff)
const createCollegeCourse = asyncHandler(async (req, res) => {
    const { collegeId } = req.params;
    const { courseName, courseCode, streams, isActive, price, isPaidOnly } = req.body;

    const categoryFields = parseCourseCategory(req.body);
    const durationSeatFields = parseDurationAndSeats(req.body);
    const fieldError = categoryFields.error || durationSeatFields.error;
    if (fieldError) {
        return res.status(400).json({
            success: false,
            message: fieldError
        });
    }

    // Check if college exists
    const college = await College.findById(collegeId);
    if (!college) {
        return res.status(404).json({
            success: false,
            message: 'College not found'
        });
    }

    // Check if course with same name exists for this college
    const existingCourse = await CollegeCourse.findOne({
        college: collegeId,
        courseName: courseName.trim()
    });

    if (existingCourse) {
        return res.status(400).json({
            success: false,
            message: 'Course with this name already exists for this college'
        });
    }

    // Process streams array
    const processedStreams = Array.isArray(streams) ? streams.map(stream => {
        const streamObj = typeof stream === 'string' ? { name: stream.trim() } : stream;
        return {
            name: streamObj.name?.trim() || '',
            price: streamObj.price !== undefined ? parseFloat(streamObj.price) : 0,
            isPaidOnly: streamObj.isPaidOnly === true || streamObj.isPaidOnly === 'true',
            isActive: streamObj.isActive !== false
        };
    }) : [];

    if (req.body.admissionLevel && !ADMISSION_LEVELS.includes(req.body.admissionLevel)) {
        return res.status(400).json({ success: false, message: 'Choose a valid admission level' });
    }

    const course = await CollegeCourse.create({
        college: collegeId,
        admissionLevel: req.body.admissionLevel || undefined,
        courseName: courseName.trim(),
        courseCode: courseCode ? courseCode.trim() : undefined,
        price: price !== undefined ? parseFloat(price) : 0,
        isPaidOnly: isPaidOnly === true || isPaidOnly === 'true',
        ...categoryFields,
        ...durationSeatFields,
        streams: processedStreams,
        isActive: isActive !== 'false' && isActive !== false,
        createdBy: req.user._id,
        updatedBy: req.user._id
    });

    await course.populate('college', 'name feeType');
    await course.populate('createdBy', 'fullName email');
    await course.populate('updatedBy', 'fullName email');

    console.log('✅ College course created:', course._id);

    res.status(201).json({
        success: true,
        message: 'Course created successfully',
        data: course
    });
});

// @desc    Update course
// @route   PUT /api/admin/colleges/:collegeId/courses/:courseId
// @access  Private (Super Admin, Staff)
const updateCollegeCourse = asyncHandler(async (req, res) => {
    const { collegeId, courseId } = req.params;
    const { courseName, courseCode, streams, isActive, price, isPaidOnly } = req.body;

    let course = await CollegeCourse.findOne({
        _id: courseId,
        college: collegeId
    });

    if (!course) {
        return res.status(404).json({
            success: false,
            message: 'Course not found'
        });
    }

    // Check if another course with same name exists for this college
    if (courseName) {
        const existingCourse = await CollegeCourse.findOne({
            _id: { $ne: courseId },
            college: collegeId,
            courseName: courseName.trim()
        });

        if (existingCourse) {
            return res.status(400).json({
                success: false,
                message: 'Course with this name already exists for this college'
            });
        }
    }

    // Process streams array if provided
    let processedStreams = course.streams;
    if (streams !== undefined) {
        processedStreams = Array.isArray(streams) ? streams.map(stream => {
            const streamObj = typeof stream === 'string' ? { name: stream.trim() } : stream;
            return {
                name: streamObj.name?.trim() || '',
                price: streamObj.price !== undefined ? parseFloat(streamObj.price) : 0,
                isPaidOnly: streamObj.isPaidOnly === true || streamObj.isPaidOnly === 'true',
                isActive: streamObj.isActive !== false
            };
        }) : [];
    }

    const updateData = {
        courseName: courseName !== undefined ? courseName.trim() : course.courseName,
        courseCode: courseCode !== undefined ? (courseCode.trim() || undefined) : course.courseCode,
        price: price !== undefined ? parseFloat(price) : course.price,
        isPaidOnly: isPaidOnly !== undefined ? (isPaidOnly === 'true' || isPaidOnly === true) : course.isPaidOnly,
        streams: processedStreams,
        isActive: isActive !== undefined ? (isActive === 'true' || isActive === true) : course.isActive,
        updatedBy: req.user._id
    };

    // Admission level: sent by the edit form; '' clears it
    if (req.body.admissionLevel !== undefined) {
        if (req.body.admissionLevel && !ADMISSION_LEVELS.includes(req.body.admissionLevel)) {
            return res.status(400).json({ success: false, message: 'Choose a valid admission level' });
        }
        if (req.body.admissionLevel) updateData.admissionLevel = req.body.admissionLevel;
        else updateData.$unset = { admissionLevel: 1 };
    }

    // Category is validated whenever it is sent (the edit form always sends it); the Active toggle
    // sends only isActive, so it still works on older courses that have no category yet.
    if (req.body.category !== undefined) {
        const categoryFields = parseCourseCategory(req.body);
        if (categoryFields.error) {
            return res.status(400).json({
                success: false,
                message: categoryFields.error
            });
        }
        Object.assign(updateData, categoryFields);
    }
    // Same for duration/seats: validated when sent (edit form), untouched by the Active toggle
    if (req.body.durationYears !== undefined || req.body.seatType !== undefined) {
        const durationSeatFields = parseDurationAndSeats(req.body);
        if (durationSeatFields.error) {
            return res.status(400).json({
                success: false,
                message: durationSeatFields.error
            });
        }
        Object.assign(updateData, durationSeatFields);
    }

    course = await CollegeCourse.findByIdAndUpdate(
        courseId,
        updateData,
        { new: true, runValidators: true }
    ).populate('college', 'name feeType')
        .populate('createdBy', 'fullName email')
        .populate('updatedBy', 'fullName email');

    console.log('✅ College course updated:', course._id);

    res.status(200).json({
        success: true,
        message: 'Course updated successfully',
        data: course
    });
});

// @desc    Delete course
// @route   DELETE /api/admin/colleges/:collegeId/courses/:courseId
// @access  Private (Super Admin, Staff)
const deleteCollegeCourse = asyncHandler(async (req, res) => {
    const { collegeId, courseId } = req.params;

    const course = await CollegeCourse.findOne({
        _id: courseId,
        college: collegeId
    });

    if (!course) {
        return res.status(404).json({
            success: false,
            message: 'Course not found'
        });
    }

    await CollegeCourse.findByIdAndDelete(courseId);

    console.log('✅ College course deleted:', courseId);

    res.status(200).json({
        success: true,
        message: 'Course deleted successfully'
    });
});

// @desc    Get all colleges with courses (Public - for registration form)
// @route   GET /api/colleges/public
// @access  Public
const getPublicColleges = asyncHandler(async (req, res) => {
    // $ne: false (not true) so institutes saved before isActive existed stay visible - no migration needed
    const colleges = await College.find({ isActive: { $ne: false } })
        .sort({ name: 1 })
        .select('name');

    // Get courses and campuses for each college
    const collegesWithCourses = await Promise.all(
        colleges.map(async (college) => {
            const courses = await CollegeCourse.find({
                college: college._id,
                isActive: { $ne: false }
            })
                .sort({ courseName: 1 })
                .select('courseName courseCode price isPaidOnly streams category sessions semesters durationYears admissionLevel');

            const campuses = await Campus.find({
                college: college._id,
                isActive: { $ne: false }
            })
                .sort({ name: 1 })
                .select('name feeType');

            return {
                _id: college._id,
                name: college.name,
                courses: courses.map(c => ({
                    _id: c._id,
                    courseName: c.courseName,
                    price: c.price,
                    isPaidOnly: c.isPaidOnly,
                    category: c.category,
                    sessions: c.sessions,
                    semesters: c.semesters,
                    durationYears: c.durationYears,
                    admissionLevel: c.admissionLevel,
                    streams: c.streams ? c.streams.filter(s => s.isActive).map(s => ({
                        name: s.name,
                        price: s.price,
                        isPaidOnly: s.isPaidOnly
                    })) : []
                })),
                campuses: campuses.map(c => ({
                    _id: c._id,
                    name: c.name,
                    code: c.code
                }))
            };
        })
    );

    res.status(200).json({
        success: true,
        count: collegesWithCourses.length,
        data: collegesWithCourses
    });
});

module.exports = {
    getColleges,
    getCollege,
    createCollege,
    updateCollege,
    deleteCollege,
    getCollegeCourses,
    createCollegeCourse,
    updateCollegeCourse,
    deleteCollegeCourse,
    getPublicColleges
};

