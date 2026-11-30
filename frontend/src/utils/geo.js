// Current position for attendance. Resolves { lat, lng, accuracy } or rejects with a message
// the person can act on (location is required to mark attendance).
export const getCurrentLocation = () => new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
        reject(new Error('Location needs a secure (https) connection.'));
        return;
    }
    if (!navigator.geolocation) {
        reject(new Error('This browser cannot share your location. Please use Chrome or Safari.'));
        return;
    }
    navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy || 0) }),
        (err) => {
            if (err.code === 1) reject(new Error('Location permission was denied. Allow location for this site in your browser settings, then try again.'));
            else if (err.code === 3) reject(new Error('Finding your location took too long. Move near a window or turn on GPS, then try again.'));
            else reject(new Error('Could not find your location. Turn on location (GPS) on this device, then try again.'));
        },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
    );
});

export const mapLink = (loc) => (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)
    ? `https://www.google.com/maps?q=${loc.lat},${loc.lng}`
    : null);
