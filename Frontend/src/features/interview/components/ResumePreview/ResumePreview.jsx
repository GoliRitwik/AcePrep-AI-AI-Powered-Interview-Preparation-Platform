import React, { useState, useEffect, useCallback } from 'react'
import ResumePaper, { A4_WIDTH, A4_HEIGHT } from './ResumePaper.jsx'
import './ResumePreview.scss'

export default function ResumePreview({
    html,
    reportTitle = 'Interview Report',
    onMeasured,
    isUpdating = false,
    isEditing = false,
    hasContent = true,
    onToggleEdit,
    onDownloadPdf,
    pdfLoading = false,
    onDownloadWord,
    wordLoading = false,
    onRebuild
}) {
    const [scale, setScale] = useState(0.92)
    const [fitScale, setFitScale] = useState(0.92)
    const [zoomMode, setZoomMode] = useState('fit') // 'fit' | 'manual'
    const [zoomPercent, setZoomPercent] = useState(92)
    const [pages, setPages] = useState(1)
    const [currentPage, setCurrentPage] = useState(1)
    const [menuOpen, setMenuOpen] = useState(false)

    const handleFitScaleChange = useCallback((nextFit) => {
        setFitScale(nextFit)
        if (zoomMode === 'fit') {
            setScale(nextFit)
            setZoomPercent(Math.round(nextFit * 100))
        }
    }, [zoomMode])

    const handleMeasured = useCallback(({ height, pages: p }) => {
        setPages(prev => (prev !== p ? p : prev))
        onMeasured?.({ height, pages: p })
    }, [onMeasured])

    const handleScrollPositionChange = useCallback((scrollTop, activeScale, totalPages) => {
        const pageHeight = A4_HEIGHT * activeScale
        const current = Math.min(totalPages, Math.max(1, Math.floor((scrollTop + 40) / pageHeight) + 1))
        setCurrentPage(prev => (prev !== current ? current : prev))
    }, [])

    const handleZoomIn = () => {
        setZoomMode('manual')
        setScale(prev => {
            const maxScale = Math.max(1.5, fitScale * 1.5)
            const next = Math.min(maxScale, Math.round((prev + 0.1) * 100) / 100)
            setZoomPercent(Math.round(next * 100))
            return next
        })
    }

    const handleZoomOut = () => {
        setZoomMode('manual')
        setScale(prev => {
            const minScale = Math.min(0.5, fitScale * 0.5)
            const next = Math.max(minScale, Math.round((prev - 0.1) * 100) / 100)
            setZoomPercent(Math.round(next * 100))
            return next
        })
    }

    const handleZoomFit = () => {
        setZoomMode('fit')
        setScale(fitScale)
        setZoomPercent(Math.round(fitScale * 100))
    }

    const handleZoom100 = () => {
        setZoomMode('manual')
        setScale(1)
        setZoomPercent(100)
    }

    const handleKeyDown = (e) => {
        if (!e.ctrlKey && !e.metaKey) return
        if (e.key === '=' || e.key === '+') {
            e.preventDefault()
            handleZoomIn()
        } else if (e.key === '-' || e.key === '_') {
            e.preventDefault()
            handleZoomOut()
        } else if (e.key === '0') {
            e.preventDefault()
            handleZoomFit()
        }
    }

    useEffect(() => {
        if (!menuOpen) return
        const close = () => setMenuOpen(false)
        window.addEventListener('click', close)
        return () => window.removeEventListener('click', close)
    }, [menuOpen])

    return (
        <div className="resume-preview-workspace" onKeyDown={handleKeyDown} tabIndex={0}>
            {/* ── TOOLBAR ── */}
            <div className="preview-toolbar">
                <div className="preview-toolbar__left">
                    <span className="preview-toolbar__job-title" title={`Tailored for: ${reportTitle}`}>
                        Tailored for: {reportTitle}
                    </span>
                    <span className="preview-toolbar__pages">
                        Page {currentPage} of {pages}
                    </span>
                    {pages > 1 && (
                        <span className="preview-toolbar__spill-chip" title="Resume exceeds 1 page">
                            Spills onto page {pages}
                        </span>
                    )}
                </div>

                <div className="preview-toolbar__center">
                    <button
                        type="button"
                        className="preview-toolbar__zoom-btn"
                        onClick={handleZoomOut}
                        title="Zoom out (Ctrl + -)"
                        aria-label="Zoom out"
                    >
                        −
                    </button>
                    <button
                        type="button"
                        className={`preview-toolbar__zoom-btn ${zoomMode === 'fit' ? 'preview-toolbar__zoom-btn--active' : ''}`}
                        onClick={handleZoomFit}
                        title="Fit to width (Ctrl + 0)"
                    >
                        Fit
                    </button>
                    <button
                        type="button"
                        className={`preview-toolbar__zoom-btn ${scale === 1 && zoomMode === 'manual' ? 'preview-toolbar__zoom-btn--active' : ''}`}
                        onClick={handleZoom100}
                        title="Actual size 100%"
                    >
                        100%
                    </button>
                    <button
                        type="button"
                        className="preview-toolbar__zoom-btn"
                        onClick={handleZoomIn}
                        title="Zoom in (Ctrl + +)"
                        aria-label="Zoom in"
                    >
                        +
                    </button>
                    <span className="preview-toolbar__zoom-readout">{zoomPercent}%</span>
                </div>

                <div className="preview-toolbar__right">
                    <button
                        type="button"
                        className={`preview-toolbar__btn preview-toolbar__btn--edit ${isEditing ? 'is-active' : ''}`}
                        onClick={onToggleEdit}
                        disabled={!hasContent}
                        title={!hasContent ? 'Rebuild once to enable editing' : (isEditing ? 'Done editing' : 'Edit resume')}
                    >
                        {isEditing ? '✓ Done' : 'Edit'}
                    </button>

                    <button
                        type="button"
                        className="preview-toolbar__btn preview-toolbar__btn--primary"
                        onClick={onDownloadPdf}
                        disabled={pdfLoading || !html}
                    >
                        {pdfLoading ? 'Generating…' : '↓ Download PDF'}
                    </button>

                    <button
                        type="button"
                        className="preview-toolbar__btn preview-toolbar__btn--secondary"
                        onClick={onDownloadWord}
                        disabled={wordLoading || !html}
                    >
                        {wordLoading ? 'Generating…' : '↓ Download Word'}
                    </button>

                    <div className="preview-toolbar__overflow-wrap" onClick={e => e.stopPropagation()}>
                        <button
                            type="button"
                            className="preview-toolbar__overflow-btn"
                            onClick={() => setMenuOpen(o => !o)}
                            aria-label="More options"
                            title="More options"
                        >
                            •••
                        </button>
                        {menuOpen && (
                            <div className="preview-toolbar__dropdown">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMenuOpen(false)
                                        onRebuild?.()
                                    }}
                                >
                                    ↺ Rebuild with different skills
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* ── THIN PROGRESS LINE (DURING LIVE PREVIEW REFRESH) ── */}
            {isUpdating && (
                <div className="preview-progress-bar">
                    <div className="preview-progress-bar__indicator" />
                </div>
            )}

            {/* ── SHARED PAPER VIEWER ── */}
            <ResumePaper
                html={html}
                scale={scale}
                zoomMode={zoomMode}
                maxFitScale={0.92}
                onScaleChange={handleFitScaleChange}
                onMeasured={handleMeasured}
                onScrollPositionChange={handleScrollPositionChange}
                showPageBreaks={true}
                preserveScroll={true}
            />
        </div>
    )
}
