import { useState, useEffect, useRef, useCallback } from 'react'
import { generateTailoredResume } from '../../services/interview.api.js'

const API_BASE_URL =
    import.meta.env.VITE_API_URL || 'http://localhost:3000'

/**
 * Streams resume generation stages via POST SSE (/api/interview/resume/generate-stream/:reportId).
 * Falls back ONCE to POST /api/interview/resume/generate/:reportId if the request fails
 * before any SSE event arrives (e.g., 404 route missing or network/proxy issue before stream).
 * Never retries automatically after an "error" event.
 */
export function useBuildStream({ reportId, payload }) {
    const [stage, setStage] = useState('init') // init | started | waiting | content | scoring | done | error
    const [html, setHtml] = useState(null)
    const [changeMap, setChangeMap] = useState(null)
    const [tailoredResume, setTailoredResume] = useState(null)
    const [error, setError] = useState(null)
    const [elapsed, setElapsed] = useState(0)

    const abortRef = useRef(null)
    const payloadRef = useRef(payload)
    payloadRef.current = payload

    const abort = useCallback(() => {
        abortRef.current?.abort()
    }, [])

    // Elapsed seconds timer (stops on done or error)
    useEffect(() => {
        if (stage === 'done' || stage === 'error') return
        const interval = setInterval(() => {
            setElapsed(prev => prev + 1)
        }, 1000)
        return () => clearInterval(interval)
    }, [stage])

    // Transition "started" -> "waiting" ("Tailoring your resume with AI") after 500ms if content hasn't arrived
    useEffect(() => {
        if (stage !== 'started') return
        const t = setTimeout(() => {
            setStage(prev => (prev === 'started' ? 'waiting' : prev))
        }, 500)
        return () => clearTimeout(t)
    }, [stage])

    useEffect(() => {
        if (!reportId) return
        const controller = new AbortController()
        abortRef.current = controller

        let anyEventReceived = false

        const runFallback = async () => {
            if (controller.signal.aborted) return
            try {
                setStage('waiting')
                const data = await generateTailoredResume({
                    reportId,
                    ...(payloadRef.current || {})
                })
                if (controller.signal.aborted) return

                const tr = data?.tailoredResume
                if (!tr?.html) {
                    throw new Error('Resume generation returned empty output.')
                }

                setHtml(tr.html)
                setChangeMap(null) // Fallback: reveal only, no highlights
                setTailoredResume(tr)
                setStage('done')
            } catch (fallbackErr) {
                if (controller.signal.aborted || fallbackErr?.name === 'AbortError' || fallbackErr?.name === 'CanceledError') return
                const status = fallbackErr?.response?.status || 500
                const msg = status === 429
                    ? 'AI quota reached. Try again in a minute.'
                    : (fallbackErr?.response?.data?.message || fallbackErr?.message || 'Resume generation failed. Please try again.')
                setError({ status, message: msg })
                setStage('error')
            }
        }

        const startStream = async () => {
            try {
                setStage('started')
                const response = await fetch(
                    `${API_BASE_URL}/api/interview/resume/generate-stream/${reportId}`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payloadRef.current || {}),
                        credentials: 'include',
                        signal: controller.signal
                    }
                )

                if (!response.ok || !response.body) {
                    // Only fall back on missing route / pre-stream transport issues (not auth/429 explicit errors)
                    if (response.status === 404 || response.status === 405 || response.status === 501 || !response.body) {
                        await runFallback()
                        return
                    }
                    let errMsg = 'Resume generation failed.'
                    try {
                        const errJson = await response.json()
                        if (errJson?.message) errMsg = errJson.message
                    } catch (_) {}
                    if (response.status === 429) {
                        errMsg = 'AI quota reached. Try again in a minute.'
                    }
                    setError({ status: response.status, message: errMsg })
                    setStage('error')
                    return
                }

                const reader = response.body.getReader()
                const decoder = new TextDecoder('utf-8')
                let buffer = ''

                while (true) {
                    const { done, value } = await reader.read()
                    if (done) break

                    buffer += decoder.decode(value, { stream: true })
                    const events = buffer.split('\n\n')
                    buffer = events.pop()

                    for (const evt of events) {
                        const lines = evt.split('\n')
                        for (const line of lines) {
                            if (!line || line.startsWith(':')) continue
                            if (!line.startsWith('data: ')) continue
                            try {
                                const data = JSON.parse(line.slice(6))
                                anyEventReceived = true

                                if (data.stage === 'started') {
                                    setStage(prev => (prev === 'init' ? 'started' : prev))
                                } else if (data.stage === 'content') {
                                    if (!data.html) {
                                        setError({ status: 500, message: 'Generated resume HTML was empty.' })
                                        setStage('error')
                                        return
                                    }
                                    setHtml(data.html)
                                    setChangeMap(data.changeMap || null)
                                    setStage('content')
                                } else if (data.stage === 'scoring') {
                                    setStage('scoring')
                                } else if (data.stage === 'done') {
                                    setTailoredResume(data.tailoredResume)
                                    setStage('done')
                                } else if (data.stage === 'error') {
                                    setError({
                                        status: data.status || 500,
                                        message: data.message || 'Resume generation failed.'
                                    })
                                    setStage('error')
                                    return
                                }
                            } catch (parseErr) {
                                // Ignore malformed chunk
                            }
                        }
                    }
                }

                // If stream ended cleanly before "done" or "error"
                if (!anyEventReceived && !controller.signal.aborted) {
                    await runFallback()
                }
            } catch (err) {
                if (controller.signal.aborted || err?.name === 'AbortError') return
                if (!anyEventReceived) {
                    await runFallback()
                } else {
                    setError({
                        status: 500,
                        message: 'Connection lost while building your resume. Please try again.'
                    })
                    setStage('error')
                }
            }
        }

        startStream()

        return () => {
            controller.abort()
        }
    }, [reportId])

    return {
        stage,
        html,
        changeMap,
        tailoredResume,
        error,
        elapsed,
        abort
    }
}
