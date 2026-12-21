export default function MiniSparkline({
    data = [],
    color = '#6366f1',
    height = 28,
    maxVal = null,
}) {
    if (!Array.isArray(data) || data.length < 2) {
        return <div style={{ height }} className="w-full" />;
    }

    const width = 120;
    const pad = 2;
    const computedMax = maxVal !== null ? maxVal : Math.max(...data, 1);
    const minVal = 0;
    const range = Math.max(computedMax - minVal, 1);

    const points = data.map((val, idx) => {
        const safeVal = Number.isFinite(Number(val)) ? Number(val) : 0;
        const x = (idx / (data.length - 1)) * width;
        const y = height - pad - ((Math.min(safeVal, computedMax) - minVal) / range) * (height - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const linePath = `M ${points.join(' L ')}`;
    const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

    return (
        <svg
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            className="w-full overflow-visible"
            style={{ height }}
            aria-hidden="true"
        >
            <path d={areaPath} fill={color} fillOpacity="0.12" />
            <path
                d={linePath}
                fill="none"
                stroke={color}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}
