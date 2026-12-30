import React, { useState, useEffect, useRef, useCallback } from 'react'
import ResumePaper from '../ResumePreview/ResumePaper.jsx'
import ScoreCompare from '../ScoreCompare/ScoreCompare.jsx'
import { useBuildStream } from './useBuildStream.js'
import { animateResume } from './animateResume.js'
import './LiveBuildView.scss'

const TIPS = [
    '3 in 4 resumes are filtered by ATS before a human sees them.',
    'Tailoring your resume to each JD improves callbacks by up to 3x.',
    'Use exact keywords from the job description — ATS matches strings.',
    'Keep your resume to 1 page if you have under 3 years of experience.',
    'Quantify achievements wherever possible — numbers stand out.',
    'Avoid tables and columns — most ATS systems cannot parse them.',
    'Your summary section is the first thing recruiters read — make it count.',
    'Skills listed in the JD as required should appear in your resume.',
    'Action verbs like Engineered, Built, Designed score higher than worked on.',
    'Remove personal pronouns (I, me, my) from resume bullet points.'
]

const STATUS_LABELS = {
    init: 'Sending your selections',
    started: 'Sending your selections',
    waiting: 'Tailoring your resume with AI',
    content: 'Applying changes',
    scoring: 'Scoring against the job description',
    done: 'Resume ready',
    error: 'Build interrupted'
}

const RotatingTip = React.memo(function RotatingTip() {
    const [tipIndex, setTipIndex] = useState(0)
    const [visible, setVisible] = useState(true)

    useEffect(() => {
        let t = null
        const interval = setInterval(() => {
            setVisible(false)
            t = setTimeout(() => {
                setTipIndex(prev => (prev + 1) % TIPS.length)
                setVisible(true)
            }, 400)
        }, 5000)
        return () => {
            clearInterval(interval)
            if (t) clearTimeout(t)
        }
    }, [])

    return (
        <div className="lv-tips">
            <p style={{ opacity: visible ? 1 : 0, transition: 'opacity 0.4s ease' }}>
                Tip: {TIPS[tipIndex]}
            </p>
        </div>
    )
})

/**
 * LiveBuildView — replaces the old dot-loader Build UI.
 *
 * Props:
 *   reportId     {string}
 *   payload      {object}  { confirmedSkills, chosenSummary, skillsWithEvidence, irrelevantSkillsToDeprioritize, summaryLabel }
 *   onDone       (tailoredResume) => void
 *   onCancel     () => void
 *   onError      () => void     (returns to Step 2 with selections kept)
 *   onViewReport () => void     (optional: view report without tailored resume)
 *   abortSignalRef {MutableRefObject} (optional external ref to trigger abort from header X button)
 */
export default function LiveBuildView({
    reportId,
    payload,
    onDone,
    onCancel,
    onError,
    onViewReport,
    abortSignalRef
}) {
    const { stage, html, changeMap, tailoredResume, error, elapsed, abort } = useBuildStream({
        reportId,
        payload
    })

    const [feedItems, setFeedItems] = useState([])
    const [linesTailored, setLinesTailored] = useState(0)
    const [skillsAdded, setSkillsAdded] = useState(0)
    const [animState, setAnimState] = useState('idle') // idle | playing | done
    const [collapseExtra, setCollapseExtra] = useState(true)

    const animControlRef = useRef(null)
    const feedListRef = useRef(null)
    const onDoneCalledRef = useRef(false)
    const onDoneRef = useRef(onDone)
    onDoneRef.current = onDone

    // Expose abort function to parent header X button
    useEffect(() => {
        if (abortSignalRef) {
            abortSignalRef.current = () => {
                animControlRef.current?.cancel()
                abort()
            }
        }
    }, [abort, abortSignalRef])

    // Auto-scroll feed list when entries append
    useEffect(() => {
        if (feedListRef.current) {
            feedListRef.current.scrollTop = feedListRef.current.scrollHeight
        }
    }, [feedItems.length])

    // Stop animation immediately on stream error
    useEffect(() => {
        if (stage === 'error') {
            animControlRef.current?.cancel()
        }
    }, [stage])

    // Unmount cleanup
    useEffect(() => {
        return () => {
            animControlRef.current?.cancel()
        }
    }, [])

    // Trigger replay once iframe finishes loading content html
    const handleDocumentReady = useCallback((doc, { scrollContainer, getScale }) => {
        setAnimState('playing')

        const ctrl = animateResume(doc, {
            scrollContainer,
            getScale,
            onChange: (entry) => {
                setFeedItems(prev => [...prev, { id: prev.length + 1, ...entry }])
                if (entry.kind === 'skill') {
                    setSkillsAdded(prev => prev + (entry.termsCount || 1))
                } else {
                    setLinesTailored(prev => prev + 1)
                }
            }
        })

        animControlRef.current = ctrl
        ctrl.promise.then(() => {
            setAnimState('done')
        })
    }, [])

    const handleSkip = () => {
        animControlRef.current?.skip()
    }

    // Phase 3: Hold 1.2s after BOTH "done" and animation finish, then call onDone(tailoredResume)
    useEffect(() => {
        if (stage !== 'done' || animState !== 'done' || !tailoredResume) return
        if (onDoneCalledRef.current) return

        const t = setTimeout(() => {
            if (!onDoneCalledRef.current) {
                onDoneCalledRef.current = true
                onDoneRef.current?.(tailoredResume)
            }
        }, 1200)

        return () => clearTimeout(t)
    }, [stage, animState, tailoredResume])

    const statusText = STATUS_LABELS[stage] || 'Tailoring your resume with AI'
    const isAnimating = animState === 'playing'
    const showScoreBlock = animState === 'done' && stage !== 'error'

    const beforeScore = tailoredResume?.scoring?.before?.score ?? tailoredResume?.atsBefore
    const afterScore = tailoredResume?.scoring?.after?.score ?? tailoredResume?.atsAfter
    const hasScore = beforeScore != null && afterScore != null

    const visibleFeed = collapseExtra && feedItems.length > 40
        ? feedItems.slice(0, 40)
        : feedItems
    const hiddenFeedCount = feedItems.length - visibleFeed.length

    return (
        <div className="lv-build">
            {/* ── LEFT COLUMN: Paper viewer (reuse ResumePaper) ── */}
            <div className="lv-build__left">
                <ResumePaper
                    html={html}
                    zoomMode="fit"
                    maxFitScale={0.95}
                    onDocumentReady={handleDocumentReady}
                    showPageBreaks={false}
                    preserveScroll={false}
                />
            </div>

            {/* ── RIGHT COLUMN: Live changes panel ── */}
            <aside className="lv-build__right">
                {/* Status Header */}
                <div className="lv-panel-header">
                    <div className="lv-panel-header__status">
                        <span className={`lv-pulse-dot ${stage === 'done' ? 'lv-pulse-dot--done' : stage === 'error' ? 'lv-pulse-dot--error' : ''}`} />
                        <span className="lv-panel-header__text">{statusText}</span>
                    </div>
                    <span className="lv-panel-header__elapsed">{elapsed}s</span>
                </div>

                {/* Error Card (2F) */}
                {stage === 'error' && (
                    <div className="lv-error-card">
                        <p className="lv-error-card__title">Could not finish building your resume</p>
                        <p className="lv-error-card__msg">{error?.message || 'Something went wrong.'}</p>
                        <div className="lv-error-card__actions">
                            <button
                                type="button"
                                className="lv-btn lv-btn--primary"
                                onClick={onError}
                            >
                                Try again
                            </button>
                            {onViewReport && (
                                <button
                                    type="button"
                                    className="lv-btn lv-btn--ghost"
                                    onClick={onViewReport}
                                >
                                    View report without resume
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* Phase 3: Score Reveal */}
                {showScoreBlock && (
                    <div className="lv-score-reveal">
                        {stage !== 'done' ? (
                            <div className="lv-scoring-shimmer">
                                <div className="lv-scoring-shimmer__bar" />
                                <span>Scoring…</span>
                            </div>
                        ) : hasScore ? (
                            <ScoreCompare
                                size="md"
                                before={beforeScore}
                                after={afterScore}
                                animateNumbers={true}
                            />
                        ) : (
                            <div className="lv-score-ready-only">
                                Resume ready
                            </div>
                        )}
                    </div>
                )}

                {/* Counters Row */}
                {stage !== 'error' && (
                    <div className="lv-counters">
                        <span>{linesTailored} {linesTailored === 1 ? 'line' : 'lines'} tailored</span>
                        <span className="lv-counters__sep">·</span>
                        <span>{skillsAdded} {skillsAdded === 1 ? 'skill' : 'skills'} added</span>
                        {isAnimating && (
                            <button
                                type="button"
                                className="lv-skip-btn"
                                onClick={handleSkip}
                            >
                                Skip animation
                            </button>
                        )}
                    </div>
                )}

                {/* Changes Feed */}
                <div className="lv-feed" ref={feedListRef}>
                    {stage !== 'error' && feedItems.length === 0 && (
                        <div className="lv-feed__placeholder">
                            {html
                                ? (changeMap ? 'Starting live replay…' : 'Revealing your tailored resume…')
                                : 'Changes will appear here as your resume is generated.'}
                        </div>
                    )}

                    {visibleFeed.map(item => (
                        <div key={item.id} className="lv-feed-item">
                            <div className={`lv-feed-item__marker lv-feed-item__marker--${item.kind}`} />
                            <div className="lv-feed-item__body">
                                <p className="lv-feed-item__title">{item.title}</p>
                                {item.subtitle && (
                                    <p className="lv-feed-item__sub">{item.subtitle}</p>
                                )}
                            </div>
                        </div>
                    ))}

                    {hiddenFeedCount > 0 && (
                        <button
                            type="button"
                            className="lv-feed__more-btn"
                            onClick={() => setCollapseExtra(false)}
                        >
                            +{hiddenFeedCount} more
                        </button>
                    )}
                </div>

                {/* Bottom Tips */}
                <div className="lv-panel-footer">
                    <RotatingTip />
                </div>
            </aside>
        </div>
    )
}
