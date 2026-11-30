import { useEffect, useRef, useState } from 'react';

// Draw a signature with a finger, stylus or mouse. onSave(blob) uploads it and returns true on success.
const SignaturePad = ({ label, value, onSave, disabled = false }) => {
    const canvasRef = useRef(null);
    const drawing = useRef(false);
    const [hasInk, setHasInk] = useState(false);
    const [editing, setEditing] = useState(!value);
    const [saving, setSaving] = useState(false);

    useEffect(() => { if (!value) setEditing(true); }, [value]);

    // Size the canvas to its box (sharp on high-density screens)
    useEffect(() => {
        if (!editing) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ratio = window.devicePixelRatio || 1;
        const { width, height } = canvas.getBoundingClientRect();
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        const ctx = canvas.getContext('2d');
        ctx.scale(ratio, ratio);
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#0E1A3D';
        setHasInk(false);
    }, [editing]);

    const point = (e) => {
        const rect = canvasRef.current.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const start = (e) => {
        if (disabled) return;
        e.preventDefault();
        canvasRef.current.setPointerCapture?.(e.pointerId);
        drawing.current = true;
        const { x, y } = point(e);
        const ctx = canvasRef.current.getContext('2d');
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 0.1, y + 0.1);
        ctx.stroke();
        setHasInk(true);
    };
    const move = (e) => {
        if (!drawing.current) return;
        e.preventDefault();
        const { x, y } = point(e);
        const ctx = canvasRef.current.getContext('2d');
        ctx.lineTo(x, y);
        ctx.stroke();
    };
    const end = () => { drawing.current = false; };

    const clear = () => {
        const canvas = canvasRef.current;
        canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
        setHasInk(false);
    };

    const save = async () => {
        if (!hasInk || saving) return;
        setSaving(true);
        try {
            // White background so the signature prints cleanly
            const src = canvasRef.current;
            const out = document.createElement('canvas');
            out.width = src.width;
            out.height = src.height;
            const ctx = out.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, out.width, out.height);
            ctx.drawImage(src, 0, 0);
            const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
            if (blob && await onSave(blob)) setEditing(false);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div>
            <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">{label}</p>
            {!editing && value ? (
                <div className="flex flex-wrap items-center gap-3">
                    <img src={value} alt={label} className="h-20 w-56 rounded border border-gray-300 bg-white object-contain dark:border-gray-600" />
                    {!disabled && (
                        <button type="button" onClick={() => setEditing(true)} className="text-sm font-semibold text-[#0E1A3D] underline underline-offset-2 dark:text-[#60A5FA]">
                            Sign again
                        </button>
                    )}
                </div>
            ) : (
                <div>
                    <canvas
                        ref={canvasRef}
                        onPointerDown={start}
                        onPointerMove={move}
                        onPointerUp={end}
                        onPointerLeave={end}
                        onPointerCancel={end}
                        aria-label={`${label}: sign inside this box`}
                        className="h-32 w-full max-w-md touch-none rounded-lg border-2 border-dashed border-gray-300 bg-white dark:border-gray-600"
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={clear} disabled={disabled || !hasInk} className="min-h-10 rounded-full border border-gray-300 px-4 text-sm font-semibold text-gray-700 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200">
                            Clear
                        </button>
                        <button type="button" onClick={save} disabled={disabled || !hasInk || saving} className="min-h-10 rounded-full bg-[#0E1A3D] px-4 text-sm font-semibold text-white hover:bg-[#0A1430] disabled:opacity-50">
                            {saving ? 'Saving…' : 'Use this signature'}
                        </button>
                        {value && (
                            <button type="button" onClick={() => setEditing(false)} className="min-h-10 px-2 text-sm text-gray-600 underline dark:text-gray-300">
                                Keep the old signature
                            </button>
                        )}
                    </div>
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Sign inside the box with your finger or mouse.</p>
                </div>
            )}
        </div>
    );
};

export default SignaturePad;
