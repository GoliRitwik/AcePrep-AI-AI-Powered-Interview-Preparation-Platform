/**
 * animateResume.js — Top-to-bottom replay inside the sandboxed preview iframe.
 *
 * Uses textContent only (never innerHTML) when typing changed lines.
 * Supports instant skip(), clean cancel() on unmount, and prefers-reduced-motion.
 */

const STYLE_CONTENT = `
.lv-hidden { visibility: hidden; }
.lv-hl { background: rgba(236, 72, 153, 0.22); transition: background 1.4s ease; }
.lv-hl.lv-fade { background: transparent; }
.lv-cursor::after { content: "|"; margin-left: 1px; opacity: 0.7; }
.lv-reduced-reveal { animation: lvFadeIn 120ms ease-out forwards; }
@keyframes lvFadeIn { from { opacity: 0; } to { opacity: 1; } }
`.trim()

const TARGET_SELECTOR =
    '.header, .section-title, .edu-row, .edu-sub, .skill-item, .org-title, .project-header, li, p[data-change], .certs, .coding'

const MAX_BUDGET_MS = 8000
const MAX_TYPED_LINES = 25

function collectTextNodes(el) {
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT, null)
    const nodes = []
    let node
    while ((node = walker.nextNode())) {
        nodes.push({ node, text: node.textContent || '' })
    }
    return nodes
}

function restoreTextNodes(textEntries) {
    for (const entry of textEntries) {
        entry.node.textContent = entry.text
    }
}

function buildFeedEntry(el) {
    const dc = el.getAttribute('data-change')
    if (el.tagName === 'P' && dc === 'rewritten') {
        const label = el.getAttribute('data-label') || 'Tailored summary'
        return {
            kind: 'summary',
            title: `Summary rewritten · ${label}`,
            subtitle: ''
        }
    }

    if (el.classList.contains('skill-item') && dc === 'added') {
        const labelText = (el.querySelector('strong')?.textContent || 'Skills')
            .replace(/:$/, '')
            .trim()
        const terms = el.getAttribute('data-terms') || ''
        return {
            kind: 'skill',
            title: `Added to ${labelText}: ${terms}`,
            subtitle: '',
            termsCount: terms ? terms.split(',').map(t => t.trim()).filter(Boolean).length : 1
        }
    }

    if (el.tagName === 'LI' && dc === 'rewritten') {
        const prev = el.parentElement?.previousElementSibling
        let contextName = 'Experience'
        if (prev) {
            const projName = prev.querySelector?.('.project-name')?.textContent?.trim()
            if (projName) contextName = projName
            else if (prev.classList?.contains('org-title')) contextName = prev.textContent.trim()
            else if (prev.textContent?.trim()) contextName = prev.textContent.trim()
        }
        const fullText = (el.textContent || '').trim()
        const snippet = fullText.length > 70 ? `${fullText.slice(0, 70)}…` : fullText
        return {
            kind: 'bullet',
            title: `Bullet tailored · ${contextName}`,
            subtitle: snippet
        }
    }

    return null
}

function scrollToElement(el, scrollContainer, scale) {
    if (!scrollContainer || !el) return
    try {
        const rect = el.getBoundingClientRect()
        const paddingTop = 24
        const centerY = rect.top * scale + paddingTop + (rect.height * scale) / 2
        const targetTop = Math.max(0, centerY - scrollContainer.clientHeight / 2)
        scrollContainer.scrollTo({ top: targetTop, behavior: 'smooth' })
    } catch (_) {}
}

export function animateResume(iframeDoc, { scrollContainer, getScale, onChange } = {}) {
    let cancelled = false
    let skipped = false
    let finished = false
    let resolvePromise = null

    const timers = new Set()
    const rafIds = new Set()
    const savedTextNodesMap = new Map()
    const emittedSet = new Set()

    const safeSetTimeout = (fn, ms) => {
        const id = setTimeout(() => {
            timers.delete(id)
            if (!cancelled && !skipped) fn()
        }, ms)
        timers.add(id)
        return id
    }

    const clearAllAsync = () => {
        for (const id of timers) clearTimeout(id)
        timers.clear()
        for (const id of rafIds) cancelAnimationFrame(id)
        rafIds.clear()
    }

    if (!iframeDoc || !iframeDoc.body) {
        return {
            skip: () => {},
            cancel: () => {},
            promise: Promise.resolve()
        }
    }

    // 1. Inject style in memory
    if (!iframeDoc.getElementById('lv-anim-style')) {
        const styleEl = iframeDoc.createElement('style')
        styleEl.id = 'lv-anim-style'
        styleEl.textContent = STYLE_CONTENT
        ;(iframeDoc.head || iframeDoc.body).appendChild(styleEl)
    }

    // 2. Collect lines in document order & hide immediately
    const elements = Array.from(iframeDoc.querySelectorAll(TARGET_SELECTOR))
    for (const el of elements) {
        el.classList.add('lv-hidden')
    }

    // Build plan
    let typedCount = 0
    const plan = elements.map(el => {
        const dc = el.getAttribute('data-change')
        const isRewritten = dc === 'rewritten'
        const isSkillAdded = el.classList.contains('skill-item') && dc === 'added'
        const textEntries = collectTextNodes(el)
        savedTextNodesMap.set(el, textEntries)
        const totalChars = textEntries.reduce((acc, t) => acc + t.text.length, 0)

        let mode = 'unchanged'
        let duration = 25
        let pause = 0

        if (isSkillAdded) {
            mode = 'skill-hl'
            duration = 120
        } else if (isRewritten) {
            if (typedCount < MAX_TYPED_LINES && totalChars > 0) {
                mode = 'type'
                duration = Math.min(700, Math.max(250, totalChars * 8))
                pause = 120
                typedCount++
            } else {
                mode = 'hl-only'
                duration = 35
            }
        }

        return {
            el,
            mode,
            duration,
            pause,
            textEntries,
            totalChars,
            feedEntry: (isRewritten || isSkillAdded) ? buildFeedEntry(el) : null
        }
    })

    // Enforce 8000ms total time budget
    const rawTotal = plan.reduce((sum, step) => sum + step.duration + step.pause, 0)
    if (rawTotal > MAX_BUDGET_MS) {
        const unchangedTotal = plan
            .filter(s => s.mode !== 'type')
            .reduce((sum, s) => sum + s.duration + s.pause, 0)
        const availableForTyping = Math.max(1500, MAX_BUDGET_MS - unchangedTotal)
        const rawTypingTotal = plan
            .filter(s => s.mode === 'type')
            .reduce((sum, s) => sum + s.duration + s.pause, 0)

        if (rawTypingTotal > 0) {
            const factor = availableForTyping / rawTypingTotal
            for (const step of plan) {
                if (step.mode === 'type') {
                    step.duration = Math.max(120, Math.round(step.duration * factor))
                    step.pause = Math.round(step.pause * factor)
                } else if (unchangedTotal > MAX_BUDGET_MS) {
                    step.duration = Math.max(10, Math.round(step.duration * 0.5))
                }
            }
        }
    }

    const emitChange = (step) => {
        if (!step.feedEntry || emittedSet.has(step.el)) return
        emittedSet.add(step.el)
        onChange?.(step.feedEntry)
    }

    const reducedMotion = typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    const revealAllImmediately = (withFadeHighlight = true) => {
        for (const step of plan) {
            step.el.classList.remove('lv-hidden', 'lv-cursor')
            restoreTextNodes(step.textEntries)
            if (step.mode !== 'unchanged' && withFadeHighlight) {
                step.el.classList.add('lv-hl', 'lv-fade')
            }
            emitChange(step)
        }
    }

    const finish = () => {
        if (finished) return
        finished = true
        clearAllAsync()
        resolvePromise?.()
    }

    const promise = new Promise((resolve) => {
        resolvePromise = resolve

        if (reducedMotion) {
            // Static reveal with highlights & feed
            for (const step of plan) {
                step.el.classList.remove('lv-hidden')
                step.el.classList.add('lv-reduced-reveal')
                if (step.mode !== 'unchanged') {
                    step.el.classList.add('lv-hl')
                }
                emitChange(step)
            }
            safeSetTimeout(finish, 180)
            return
        }

        let idx = 0

        const typeElement = (step, done) => {
            const { el, duration, textEntries, totalChars } = step
            for (const entry of textEntries) {
                entry.node.textContent = ''
            }
            el.classList.remove('lv-hidden')
            el.classList.add('lv-hl', 'lv-cursor')

            const scale = getScale ? getScale() : 1
            scrollToElement(el, scrollContainer, scale)
            emitChange(step)

            const startTime = performance.now()

            const frame = (now) => {
                if (cancelled || skipped) return
                const progress = Math.min(1, (now - startTime) / duration)
                const charsToShow = Math.floor(totalChars * progress)

                let remaining = charsToShow
                for (const entry of textEntries) {
                    if (remaining <= 0) {
                        entry.node.textContent = ''
                    } else if (remaining >= entry.text.length) {
                        entry.node.textContent = entry.text
                        remaining -= entry.text.length
                    } else {
                        entry.node.textContent = entry.text.slice(0, remaining)
                        remaining = 0
                    }
                }

                if (progress < 1) {
                    const id = requestAnimationFrame(frame)
                    rafIds.add(id)
                } else {
                    restoreTextNodes(textEntries)
                    el.classList.remove('lv-cursor')
                    safeSetTimeout(() => el.classList.add('lv-fade'), 1200)
                    done()
                }
            }

            const id = requestAnimationFrame(frame)
            rafIds.add(id)
        }

        const runNext = () => {
            if (cancelled || skipped) return
            if (idx >= plan.length) {
                finish()
                return
            }

            const step = plan[idx++]

            if (step.mode === 'unchanged') {
                step.el.classList.remove('lv-hidden')
                safeSetTimeout(runNext, step.duration)
            } else if (step.mode === 'skill-hl' || step.mode === 'hl-only') {
                step.el.classList.remove('lv-hidden')
                step.el.classList.add('lv-hl')
                const scale = getScale ? getScale() : 1
                scrollToElement(step.el, scrollContainer, scale)
                emitChange(step)
                safeSetTimeout(() => step.el.classList.add('lv-fade'), 1200)
                safeSetTimeout(runNext, step.duration)
            } else {
                // type
                typeElement(step, () => {
                    if (step.pause > 0) safeSetTimeout(runNext, step.pause)
                    else runNext()
                })
            }
        }

        runNext()
    })

    return {
        skip: () => {
            if (skipped || cancelled || finished) return
            skipped = true
            clearAllAsync()
            revealAllImmediately(true)
            finish()
        },
        cancel: () => {
            if (cancelled) return
            cancelled = true
            clearAllAsync()
            finish()
        },
        promise
    }
}
