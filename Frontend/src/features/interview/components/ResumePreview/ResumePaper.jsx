import React, { useState, useEffect, useRef, useCallback } from 'react'
import './ResumePreview.scss'

export const A4_WIDTH = 794
export const A4_HEIGHT = 1123

/**
 * Shared single-scroll-area A4 paper viewer with iframe scaling,
 * height measurement, font re-measure, skeleton loader, and optional page-break lines.
 */
export default function ResumePaper({
    html,
    scale: controlledScale,
    zoomMode = 'fit',
    maxFitScale = 0.92,
    onScaleChange,
    onMeasured,
    onScrollPositionChange,
    onDocumentReady,
    showPageBreaks = true,
    preserveScroll = true
}) {
    const containerRef = useRef(null)
    const iframeRef = useRef(null)
    const [rawHeight, setRawHeight] = useState(A4_HEIGHT)
    const [internalScale, setInternalScale] = useState(maxFitScale)
    const [pages, setPages] = useState(1)
    const [loaded, setLoaded] = useState(false)

    const savedScrollTopRef = useRef(0)
    const onMeasuredRef = useRef(onMeasured)
    const onScaleChangeRef = useRef(onScaleChange)
    const onDocumentReadyRef = useRef(onDocumentReady)
    const lastMeasuredRef = useRef({ height: A4_HEIGHT, pages: 1 })
    const docReadyFiredRef = useRef(false)

    const scale = controlledScale != null ? controlledScale : internalScale

    useEffect(() => { onMeasuredRef.current = onMeasured }, [onMeasured])
    useEffect(() => { onScaleChangeRef.current = onScaleChange }, [onScaleChange])
    useEffect(() => { onDocumentReadyRef.current = onDocumentReady }, [onDocumentReady])

    const calculateFitScale = useCallback(() => {
        if (!containerRef.current) return maxFitScale
        const availableWidth = containerRef.current.clientWidth - 48 // 24px padding each side
        if (availableWidth <= 0) return maxFitScale
        const fit = availableWidth / A4_WIDTH
        return Math.max(0.4, Math.min(maxFitScale, fit))
    }, [maxFitScale])

    const updateFitScale = useCallback(() => {
        if (zoomMode !== 'fit') return
        const fit = calculateFitScale()
        setInternalScale(prev => (Math.abs(fit - prev) > 0.002 ? fit : prev))
        onScaleChangeRef.current?.(fit)
    }, [calculateFitScale, zoomMode])

    useEffect(() => {
        updateFitScale()
        let rafId = null
        const ro = new ResizeObserver(() => {
            if (rafId) cancelAnimationFrame(rafId)
            rafId = requestAnimationFrame(updateFitScale)
        })
        if (containerRef.current) ro.observe(containerRef.current)
        return () => {
            if (rafId) cancelAnimationFrame(rafId)
            ro.disconnect()
        }
    }, [updateFitScale])

    const measureIframe = useCallback(() => {
        const iframe = iframeRef.current
        if (!iframe || !iframe.contentDocument) return null

        try {
            const doc = iframe.contentDocument
            const docEl = doc.documentElement
            const body = doc.body
            const measured = Math.max(
                docEl ? docEl.scrollHeight : 0,
                body ? body.scrollHeight : 0,
                A4_HEIGHT
            )

            if (measured > 0) {
                const computedPages = Math.max(1, Math.ceil(measured / A4_HEIGHT))
                if (lastMeasuredRef.current.height !== measured) {
                    lastMeasuredRef.current.height = measured
                    setRawHeight(measured)
                }
                if (lastMeasuredRef.current.pages !== computedPages) {
                    lastMeasuredRef.current.pages = computedPages
                    setPages(computedPages)
                }
                onMeasuredRef.current?.({ height: measured, pages: computedPages })
            }
            return doc
        } catch (e) {
            console.warn('Could not measure iframe:', e)
            return null
        }
    }, [])

    const handleIframeLoad = useCallback(() => {
        const doc = measureIframe()
        const iframe = iframeRef.current
        if (doc && !docReadyFiredRef.current) {
            docReadyFiredRef.current = true
            onDocumentReadyRef.current?.(doc, {
                scrollContainer: containerRef.current,
                getScale: () => scale
            })
        }
        setLoaded(true)

        try {
            if (iframe?.contentDocument?.fonts?.ready) {
                iframe.contentDocument.fonts.ready.then(() => {
                    measureIframe()
                })
            }
        } catch (_) {}
    }, [measureIframe, scale])

    // Reset docReady flag only when html clears or changes meaningfully if not loaded
    useEffect(() => {
        if (!html) {
            setLoaded(false)
            docReadyFiredRef.current = false
        }
    }, [html])

    // Preserve scrollTop across html updates
    useEffect(() => {
        if (preserveScroll && containerRef.current && savedScrollTopRef.current > 0) {
            containerRef.current.scrollTop = savedScrollTopRef.current
        }
    }, [html, rawHeight, preserveScroll])

    const handleScroll = () => {
        if (!containerRef.current) return
        const st = containerRef.current.scrollTop
        savedScrollTopRef.current = st
        onScrollPositionChange?.(st, scale, pages)
    }

    const wrapperWidth = A4_WIDTH * scale
    const wrapperHeight = rawHeight * scale

    return (
        <div
            className="preview-scroll-container"
            ref={containerRef}
            onScroll={handleScroll}
        >
            {!html || !loaded ? (
                <div
                    className="preview-paper-skeleton"
                    style={{
                        width: wrapperWidth || A4_WIDTH * maxFitScale,
                        minHeight: wrapperHeight || A4_HEIGHT * maxFitScale
                    }}
                >
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--title" />
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--sub" />

                    <div className="preview-paper-skeleton__sec-wrap">
                        <div className="preview-paper-skeleton__line preview-paper-skeleton__line--sec" />
                        <div className="preview-paper-skeleton__rule" />
                    </div>
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w100" />
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w90" />
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w80" />

                    <div className="preview-paper-skeleton__sec-wrap">
                        <div className="preview-paper-skeleton__line preview-paper-skeleton__line--sec" />
                        <div className="preview-paper-skeleton__rule" />
                    </div>
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w80" />
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w70" />
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w90" />

                    <div className="preview-paper-skeleton__sec-wrap">
                        <div className="preview-paper-skeleton__line preview-paper-skeleton__line--sec" />
                        <div className="preview-paper-skeleton__rule" />
                    </div>
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w100" />
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w90" />
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w70" />
                    <div className="preview-paper-skeleton__line preview-paper-skeleton__line--w80" />
                </div>
            ) : null}

            <div
                className="preview-paper-wrapper"
                style={{
                    width: wrapperWidth,
                    height: wrapperHeight,
                    display: html ? 'block' : 'none',
                    ...(loaded ? {} : { position: 'absolute', opacity: 0, pointerEvents: 'none', left: '-9999px' })
                }}
            >
                <iframe
                    ref={iframeRef}
                    srcDoc={html || ''}
                    onLoad={html ? handleIframeLoad : undefined}
                    scrolling="no"
                    sandbox="allow-same-origin"
                    title="Resume preview"
                    className="preview-iframe"
                    style={{
                        width: A4_WIDTH,
                        height: rawHeight,
                        transform: `scale(${scale})`,
                        transformOrigin: 'top left'
                    }}
                />

                {showPageBreaks && pages > 1 && Array.from({ length: pages - 1 }).map((_, i) => {
                    const pageNum = i + 2
                    const topPosition = (pageNum - 1) * A4_HEIGHT * scale
                    return (
                        <div
                            key={pageNum}
                            className="page-break-line"
                            style={{ top: `${topPosition}px` }}
                        >
                            <span className="page-break-line__badge">
                                Page {pageNum} starts here
                            </span>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
