// Current position for attendance. Resolves { lat, lng, accuracy } or rejects with an Error whose
// message the person can act on and whose `reason` picks the help guide to show:
// 'insecure' | 'unsupported' | 'site-blocked' | 'device-off' | 'timeout' | 'unavailable'.
const fail = (reason, message) => Object.assign(new Error(message), { reason });

const askPosition = (options) => new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
});

// Is the site permission itself granted? ('granted' | 'denied' | 'prompt' | null when unknown)
const sitePermission = async () => {
    try {
        const status = await navigator.permissions?.query({ name: 'geolocation' });
        return status?.state || null;
    } catch { return null; }
};

export const getCurrentLocation = async () => {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
        throw fail('insecure', 'Location needs a secure (https) connection.');
    }
    if (!navigator.geolocation) {
        throw fail('unsupported', 'This browser cannot share your location. Please use Chrome or Edge.');
    }
    const toPos = (pos) => ({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy || 0) });
    try {
        return toPos(await askPosition({ enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }));
    } catch (err) {
        if (err.code === 1) {
            // Site allowed but still refused: the computer's own location switch is off
            if (await sitePermission() === 'granted') {
                throw fail('device-off', 'Location is turned off on this computer or phone. Turn it on, then try again.');
            }
            throw fail('site-blocked', 'Location is blocked for this site. Allow it in your browser, then try again.');
        }
        // Laptops have no GPS: try again with Wi-Fi based location, which is quicker and works indoors
        try {
            return toPos(await askPosition({ enableHighAccuracy: false, timeout: 20000, maximumAge: 300000 }));
        } catch (err2) {
            if (err2.code === 1) throw fail('site-blocked', 'Location is blocked for this site. Allow it in your browser, then try again.');
            if (err2.code === 3) throw fail('timeout', 'Finding your location took too long. Turn on Wi-Fi and location, then try again.');
            throw fail('unavailable', 'Could not find your location. Turn on location and Wi-Fi on this device, then try again.');
        }
    }
};

export const mapLink = (loc) => (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)
    ? `https://www.google.com/maps?q=${loc.lat},${loc.lng}`
    : null);
