import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Trash2, Eraser, Pencil, X, ChevronUp, ChevronDown, MousePointer2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface DrawingCanvasProps {
  isActive: boolean;
  onClose: () => void;
  containerRef: React.RefObject<HTMLDivElement>;
}

const CHUNK_SIZE = 2000; // Safe height for all mobile browsers

// Persist drawing data between remounts within the same session
const globalCanvasData = new Map<number, string>();

interface CanvasChunkProps {
  index: number;
  width: number;
  height: number;
  canvasRefs: React.MutableRefObject<(HTMLCanvasElement | null)[]>;
  restoreCanvasData: (index: number) => void;
  saveCanvasData: (index: number) => void;
}

const CanvasChunk = React.memo(({ index, width, height, canvasRefs, restoreCanvasData, saveCanvasData }: CanvasChunkProps) => {
  const localRef = useRef<HTMLCanvasElement>(null);
  
  useEffect(() => {
    if (localRef.current) {
      canvasRefs.current[index] = localRef.current;
      restoreCanvasData(index);
    }
    return () => {
      saveCanvasData(index);
      canvasRefs.current[index] = null;
    };
  }, [index, canvasRefs, restoreCanvasData, saveCanvasData]);

  return (
    <canvas
      ref={localRef}
      width={width}
      height={height}
      className="absolute left-0 pointer-events-none"
      style={{ top: index * height }}
    />
  );
});

const DrawingCanvas = React.memo(({ isActive, onClose, containerRef }: DrawingCanvasProps) => {
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const [numChunks, setNumChunks] = useState(1);
  const [containerWidth, setContainerWidth] = useState(window.innerWidth);
  
  const [isDrawing, setIsDrawing] = useState(false);
  const [color, setColor] = useState('#ef4444'); // Default red
  const [lineWidth, setLineWidth] = useState(3);
  const [tool, setTool] = useState<'pen' | 'eraser' | 'navigation'>('pen');
  const [isPaletteCollapsed, setIsPaletteCollapsed] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(window.innerHeight);
  const startPos = useRef({ x: 0, y: 0, clientX: 0, clientY: 0 });
  const startTime = useRef(0);
  
  const colors = [
    { name: 'Kırmızı', value: '#ef4444' },
    { name: 'Mavi', value: '#3b82f6' },
    { name: 'Yeşil', value: '#10b981' },
    { name: 'Siyah', value: '#171717' },
    { name: 'Sarı', value: '#eab308' },
    { name: 'Mor', value: '#a855f7' },
    { name: 'Turuncu', value: '#f97316' },
  ];

  const thicknesses = [2, 4, 8, 12];

  // Clear unused state
  const isDrawingInternalRef = useRef(false);

  const getCoordinates = useCallback((e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
    if (!containerRef.current) return { x: 0, y: 0 };
    
    const containerRect = containerRef.current.getBoundingClientRect();
    
    const clientX = 'touches' in e && e.touches.length > 0 
      ? e.touches[0].clientX 
      : 'changedTouches' in e && e.changedTouches.length > 0
      ? e.changedTouches[0].clientX
      : (e as MouseEvent).clientX;

    const clientY = 'touches' in e && e.touches.length > 0 
      ? e.touches[0].clientY 
      : 'changedTouches' in e && e.changedTouches.length > 0
      ? e.changedTouches[0].clientY
      : (e as MouseEvent).clientY;

    return {
      x: clientX - containerRect.left + containerRef.current.scrollLeft,
      y: clientY - containerRect.top + containerRef.current.scrollTop
    };
  }, [containerRef]);

  const numChunksRef = useRef(numChunks);
  useEffect(() => {
    numChunksRef.current = numChunks;
  }, [numChunks]);

  const containerWidthRef = useRef(containerWidth);
  useEffect(() => {
    containerWidthRef.current = containerWidth;
  }, [containerWidth]);

  useEffect(() => {
    if (!containerRef.current) return;
    const scroller = containerRef.current;
    
    const handleScroll = () => {
      setScrollTop(scroller.scrollTop);
    };
    
    const observer = new ResizeObserver(() => {
      setViewportHeight(scroller.offsetHeight);
    });
    
    observer.observe(scroller);
    scroller.addEventListener('scroll', handleScroll, { passive: true });
    
    return () => {
      scroller.removeEventListener('scroll', handleScroll);
      observer.disconnect();
    };
  }, [containerRef]);

  // Determine which chunks are visible (current, one above, one below for smooth scrolling)
  const visibleChunkIndices = React.useMemo(() => {
    const start = Math.floor(scrollTop / CHUNK_SIZE);
    const end = Math.floor((scrollTop + viewportHeight) / CHUNK_SIZE);
    const indices = [];
    // We add a buffer of 1 or 2 chunks
    for (let i = Math.max(0, start - 1); i <= Math.min(numChunks - 1, end + 1); i++) {
      indices.push(i);
    }
    return indices;
  }, [scrollTop, viewportHeight, numChunks]);

  const saveCanvasData = useCallback((index?: number) => {
    if (typeof index === 'number') {
      const canvas = canvasRefs.current[index];
      if (canvas) {
        globalCanvasData.set(index, canvas.toDataURL());
      }
    } else {
      canvasRefs.current.forEach((canvas, i) => {
        if (canvas) {
          globalCanvasData.set(i, canvas.toDataURL());
        }
      });
    }
  }, []);

  const restoreCanvasData = useCallback((index?: number) => {
    const restoreOne = (i: number) => {
      const dataUrl = globalCanvasData.get(i);
      const canvas = canvasRefs.current[i];
      if (canvas && dataUrl) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const img = new Image();
          img.onload = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0);
          };
          img.src = dataUrl;
        }
      }
    };

    if (typeof index === 'number') {
      restoreOne(index);
    } else {
      canvasRefs.current.forEach((_, i) => restoreOne(i));
    }
  }, []);

  const checkHeight = useCallback(() => {
    if (!containerRef.current) return;
    
    // Calculate needed chunks based on scrollHeight
    const h = Math.max(containerRef.current.scrollHeight, containerRef.current.offsetHeight);
    const w = containerRef.current.clientWidth;
    const needed = Math.max(1, Math.ceil(h / CHUNK_SIZE));
    
    if (needed > numChunksRef.current || (w !== containerWidthRef.current && w > 0)) {
      saveCanvasData();
      setNumChunks(needed);
      setContainerWidth(w);
      // Delay restore to allow new canvases to mount
      setTimeout(restoreCanvasData, 150);
    }
  }, [containerRef, saveCanvasData, restoreCanvasData]);

  const startDrawing = useCallback((e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
    if (!isActive || tool === 'navigation') return;
    
    const { x, y } = getCoordinates(e);
    
    // Ensure we have enough chunks for this Y coordinate
    const activeChunkIndex = Math.floor(y / CHUNK_SIZE);
    if (activeChunkIndex >= numChunksRef.current) {
       checkHeight();
       // We might need to wait for the chunk, but usually it's fast enough on next frame.
       // However, to be safe, we can trigger the draw on next tick if it was missing
    }

    setIsDrawing(true);
    
    // Only begin path on the relevant chunk
    const canvas = canvasRefs.current[activeChunkIndex];
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.beginPath();
        ctx.moveTo(x, y - activeChunkIndex * CHUNK_SIZE);
      }
    }

    if (e.cancelable) e.preventDefault();
  }, [isActive, tool, getCoordinates, checkHeight]);

  const draw = useCallback((e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
    if (!isDrawing || !isActive || tool === 'navigation') return;
    
    const { x, y } = getCoordinates(e);
    const activeChunkIndex = Math.floor(y / CHUNK_SIZE);
    
    // Draw on the current chunk and potentially the neighboring chunk if the line crosses
    // For simplicity and speed, we draw on the chunk containing the point
    // A tiny gap at boundaries is acceptable for much better performance
    const canvas = canvasRefs.current[activeChunkIndex];
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.strokeStyle = tool === 'eraser' ? '#ffffff00' : color;
        ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
        ctx.lineWidth = tool === 'eraser' ? 20 : lineWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        
        ctx.lineTo(x, y - activeChunkIndex * CHUNK_SIZE);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y - activeChunkIndex * CHUNK_SIZE);
      }
    }
    
    if (e.cancelable) e.preventDefault();
  }, [isDrawing, isActive, color, lineWidth, tool, getCoordinates]);

  const stopDrawing = useCallback((e?: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
    if (!isDrawing) return;
    
    setIsDrawing(false);
    
    canvasRefs.current.forEach((canvas) => {
      const ctx = canvas?.getContext('2d');
      if (ctx) ctx.closePath();
    });

    // Save state after each stroke - CRITICAL for persistence
    canvasRefs.current.forEach((canvas, i) => {
      if (canvas) {
        globalCanvasData.set(i, canvas.toDataURL());
      }
    });
  }, [isDrawing]);

  // Use passive: false for touchstart/move to allow preventDefault (blocking scroll/click while drawing)
  useEffect(() => {
    const scroller = containerRef.current;
    if (!scroller || !isActive || tool === 'navigation') return;

    const onMouseDown = (e: any) => {
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('#drawing-toolbar')) return;
        startDrawing(e);
    };
    
    const onTouchStart = (e: any) => {
        if (e.touches && e.touches.length > 1) return;
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('#drawing-toolbar')) return;

        // CRITICAL: Block click and scroll immediately if we intend to draw
        if (tool === 'pen' || tool === 'eraser') {
            if (e.cancelable) e.preventDefault();
            startDrawing(e);
        }
    };

    const onMouseMove = (e: any) => draw(e);
    const onMouseUp = (e: any) => stopDrawing(e);
    const onTouchMove = (e: any) => {
        if (e.touches && e.touches.length > 1) return;

        if ((tool === 'pen' || tool === 'eraser') && isDrawing) {
            if (e.cancelable) e.preventDefault();
            draw(e);
        }
    };
    const onTouchEnd = (e: any) => stopDrawing(e);

    // Use capture: true to ensure we intercept events before children (like question buttons)
    scroller.addEventListener('mousedown', onMouseDown, { capture: true });
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    
    scroller.addEventListener('touchstart', onTouchStart, { passive: false, capture: true });
    scroller.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);

    return () => {
      scroller.removeEventListener('mousedown', onMouseDown, { capture: true });
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      scroller.removeEventListener('touchstart', onTouchStart, { capture: true });
      scroller.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [isActive, tool, isDrawing, startDrawing, draw, stopDrawing, containerRef]);

  const clearCanvas = () => {
    globalCanvasData.clear();
    canvasRefs.current.forEach((canvas) => {
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    });
  };

  // PERSISTENCE LOGIC: Sync with global storage
  useEffect(() => {
    if (isActive) {
      setTimeout(restoreCanvasData, 50);
    }
    return () => {
      saveCanvasData();
    };
  }, [isActive, restoreCanvasData, saveCanvasData]);

  useEffect(() => {
    if (!containerRef.current) return;

    // Use ResizeObserver on the container AND its children to catch Virtuoso height changes
    const observer = new ResizeObserver(() => checkHeight());
    
    observer.observe(containerRef.current);
    
    // Also observe the content children if they exist
    const children = Array.from(containerRef.current.children);
    children.forEach(child => observer.observe(child));

    // Also use a Periodic check as a fallback for virtualization edge cases
    const interval = setInterval(checkHeight, 1000);

    return () => {
      observer.disconnect();
      clearInterval(interval);
    };
  }, [containerRef, checkHeight]);

  return (
    <>
      {/* Canvas Overlay - Chunked approach to avoid mobile browser canvas size limits */}
      <div 
        id="drawing-canvas-overlay"
        className="absolute top-0 left-0 w-full z-[115] pointer-events-none touch-none"
        style={{ height: numChunks * CHUNK_SIZE }}
      >
          {visibleChunkIndices.map((i) => (
             <CanvasChunk
                key={i}
                index={i}
                width={containerWidth}
                height={CHUNK_SIZE}
                canvasRefs={canvasRefs}
                restoreCanvasData={restoreCanvasData}
                saveCanvasData={saveCanvasData}
             />
          ))}
      </div>

      {/* Drawing Toolbar - Improved Professional UI */}
      <AnimatePresence>
        {isActive && (
          <motion.div
            id="drawing-toolbar"
            drag
            dragMomentum={false}
            dragElastic={0.05}
            initial={{ opacity: 0, scale: 0.9, x: 20 }}
            animate={{ opacity: 1, scale: 1, x: 0 }}
            exit={{ opacity: 0, scale: 0.9, x: 20 }}
            className="fixed bottom-24 right-4 md:right-8 z-[130] flex flex-col items-center select-none pointer-events-auto"
            style={{ cursor: 'grab' }}
            whileDrag={{ cursor: 'grabbing', scale: 1.05 }}
            onPointerDown={(e) => {
              // Prevent drawing mode from taking over while interacting with toolbar
              e.stopPropagation();
            }}
          >
            <div className={`bg-white/95 backdrop-blur-3xl p-1.5 md:p-2 rounded-[2rem] shadow-[0_22px_55px_rgba(0,0,0,0.22)] border border-white/60 flex flex-col items-center space-y-2 md:space-y-3 min-w-[50px] md:min-w-[58px] transition-all duration-500 ease-in-out ${isMinimized ? 'h-12 overflow-hidden' : 'h-auto'}`}>
              
              {/* Professional Pull Handle & Minimize Toggle */}
              <button 
                onClick={() => setIsMinimized(!isMinimized)}
                className="w-full flex flex-col items-center py-1 group"
              >
                <div className={`w-7 h-1 rounded-full mb-0.5 transition-all duration-300 ${isMinimized ? 'bg-blue-600 w-9' : 'bg-neutral-300 group-hover:bg-neutral-400 opacity-60'}`} />
                {isMinimized && (
                   <div className="flex flex-col items-center animate-bounce">
                      <ChevronDown className="w-3.5 h-3.5 text-blue-600" />
                   </div>
                )}
              </button>

              {!isMinimized && (
                <>
                  {/* Navigation Tool */}
                  <button
                    onClick={() => setTool(tool === 'navigation' ? 'pen' : 'navigation')}
                    className={`p-2.5 rounded-xl transition-all duration-75 active:scale-90 flex flex-col items-center ${tool === 'navigation' ? 'bg-blue-600 text-white shadow-xl scale-105' : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100'}`}
                    title="Gezinme Modu (Kaydırmak için)"
                  >
                    <MousePointer2 className="w-3.5 h-3.5 md:w-4 md:h-4" />
                    <span className="text-[7px] font-bold mt-0.5 uppercase tracking-tighter">GEZİN</span>
                  </button>

                  <div className="w-full h-px bg-neutral-200/30" />

                  {/* Colors Palette with Live Preview */}
                  <div className="flex flex-col items-center space-y-1.5">
                    <button 
                      onClick={() => setIsPaletteCollapsed(!isPaletteCollapsed)}
                      className="p-1 text-neutral-400 hover:text-neutral-900 transition-colors"
                    >
                      {isPaletteCollapsed ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
                    </button>
                    
                    <AnimatePresence>
                      {!isPaletteCollapsed && (
                        <motion.div 
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="flex flex-col space-y-1.5 overflow-hidden py-0.5"
                        >
                          <div className="grid grid-cols-1 gap-1.5">
                            {colors.map((c) => (
                              <button
                                key={c.value}
                                onClick={() => { setColor(c.value); setTool('pen'); }}
                                className={`w-5 h-5 md:w-7 md:h-7 rounded-full transition-all duration-75 active:scale-125 ${color === c.value && tool === 'pen' ? 'scale-110 ring-1 ring-neutral-900 ring-offset-1 shadow-lg' : 'hover:scale-105 opacity-80 hover:opacity-100 shadow-sm'}`}
                                style={{ backgroundColor: c.value }}
                              />
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                    
                    {isPaletteCollapsed && tool === 'pen' && (
                      <div 
                        className="w-5 h-5 md:w-7 md:h-7 rounded-full ring-1 ring-neutral-900 ring-offset-1 shadow-lg transition-all duration-300"
                        style={{ backgroundColor: color }}
                      />
                    )}
                  </div>

                  <div className="w-full h-px bg-neutral-200/30" />

                  {/* Action Tools */}
                  <div className="flex flex-col space-y-1.5">
                    <button
                      onClick={() => setTool('eraser')}
                      className={`p-2.5 rounded-xl transition-all duration-75 active:scale-90 ${tool === 'eraser' ? 'bg-neutral-900 text-white shadow-xl scale-105' : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100'}`}
                      title="Silgi"
                    >
                      <Eraser className="w-3.5 h-3.5 md:w-4 md:h-4" />
                    </button>

                    <button
                      onClick={clearCanvas}
                      className="p-2.5 text-neutral-400 hover:bg-red-50 hover:text-red-600 rounded-xl transition-all duration-75 active:scale-95"
                      title="Tümünü Temizle"
                    >
                      <Trash2 className="w-3.5 h-3.5 md:w-4 md:h-4" />
                    </button>
                  </div>

                  <div className="w-full h-px bg-neutral-200/30" />

                  {/* Close button optimized */}
                  <button
                    onClick={onClose}
                    className="p-2.5 bg-red-500 text-white rounded-xl hover:bg-red-600 transition-all shadow-md active:scale-95"
                    title="Kapat"
                  >
                    <X className="w-3.5 h-3.5 md:w-4 md:h-4" />
                  </button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
});

export default DrawingCanvas;
