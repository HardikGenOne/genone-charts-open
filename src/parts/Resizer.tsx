import {useRef} from 'react';
/** The top edge of a panel under the chart. Drag it, or use the arrow keys */
export function Resizer({label, height, onChange}: {label: string; height: number; onChange: (h: number) => void}) {
  const start = useRef<[number, number] | null>(null), size = (h: number) => onChange(Math.round(Math.max(200, Math.min(innerHeight - 340, h))));
  return <div role="separator" aria-orientation="horizontal" aria-label={label} aria-valuenow={height} tabIndex={0} className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize touch-none rounded-full hover:bg-accent/50 focus-visible:bg-accent/50 max-lg:hidden"
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); start.current = [e.clientY, height]; }} onPointerMove={e => { if (start.current) size(start.current[1] + start.current[0] - e.clientY); }} onPointerUp={() => { start.current = null; }}
    onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); size(height + (e.key === 'ArrowUp' ? 24 : -24)); } }} />;
}
