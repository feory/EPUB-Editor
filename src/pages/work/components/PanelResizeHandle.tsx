import React, { useCallback, useEffect, useRef, useState } from 'react';

interface PanelResizeHandleProps {
    width: number;
    onResize: (width: number) => void;
    min?: number;
    max?: number;
    side?: 'left' | 'right';   // borda onde fica (a conta é a mesma: arrastar para a esquerda aumenta `width`)
    armDelay?: number;         // ms com o rato em cima antes de se poder arrastar (evita arrastos sem querer); sem isto, logo
}

// Pega na borda esquerda dos painéis fixos à direita (PDF, Galeria, Validações, Diff,
// Gramática) — arrastar aumenta/diminui a largura partilhada por todos (mesmas dimensões).
export const PanelResizeHandle: React.FC<PanelResizeHandleProps> = ({ width, onResize, min = 400, max = 1400, side = 'left', armDelay = 0 }) => {
    const [armed, setArmed] = useState(armDelay === 0);
    const timer = useRef(0);
    const dragging = useRef(false);
    useEffect(() => () => clearTimeout(timer.current), []);
    const onEnter = () => { if (armDelay) timer.current = window.setTimeout(() => setArmed(true), armDelay); };
    const onLeave = () => { if (!armDelay || dragging.current) return; clearTimeout(timer.current); setArmed(false); };

    const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (!armed) return;
        e.preventDefault();
        dragging.current = true;
        const handle = e.currentTarget;
        // Pointer capture: garante que pointermove/pointerup continuam a chegar a ESTE
        // elemento mesmo com o rato sobre o iframe do editor (documento diferente — um
        // mouseup lá dentro nunca chegaria a um listener na window, o arrasto ficava
        // "preso" e qualquer movimento seguinte continuava a redimensionar sem o botão).
        handle.setPointerCapture(e.pointerId);
        const startX = e.clientX;
        const startWidth = width;

        const onMove = (ev: PointerEvent) => {
            if (ev.buttons === 0) { stop(); return; } // botão já largado — não devia estar a arrastar
            onResize(Math.min(max, Math.max(min, startWidth + (startX - ev.clientX))));
        };
        const stop = () => {
            dragging.current = false;
            if (armDelay && !handle.matches(':hover')) setArmed(false);
            handle.releasePointerCapture(e.pointerId);
            handle.removeEventListener('pointermove', onMove);
            handle.removeEventListener('pointerup', stop);
            handle.removeEventListener('pointercancel', stop);
        };
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', stop);
        handle.addEventListener('pointercancel', stop);
    }, [armed, armDelay, width, onResize, min, max]);

    return (
        <div
            onPointerDown={onPointerDown}
            onPointerEnter={onEnter}
            onPointerLeave={onLeave}
            className={`absolute top-0 bottom-0 w-1.5 z-10 ${armed ? 'cursor-col-resize hover:bg-primary/30 active:bg-primary/40' : ''} ${side === 'left' ? 'left-0 -ml-0.5' : 'right-0 -mr-0.5'}`}
        />
    );
};
