const { containsTerm, normalizeTokens } = require("../services/ats.service")

/**
 * Extract lowercase alphanumeric words >= 3 characters for Jaccard similarity.
 */
function wordSet(str) {
    const words = (String(str || "").toLowerCase().match(/[a-z0-9]+/g) || [])
        .filter(w => w.length >= 3)
    return new Set(words)
}

function jaccardSimilarity(setA, setB) {
    if (setA.size === 0 && setB.size === 0) return 1
    if (setA.size === 0 || setB.size === 0) return 0
    let intersection = 0
    for (const w of setA) {
        if (setB.has(w)) intersection++
    }
    const union = setA.size + setB.size - intersection
    return union === 0 ? 0 : intersection / union
}

/**
 * Classify whether a bullet is "kept" (Jaccard >= 0.75 against any original line)
 * or "rewritten".
 */
function classifyBullet(bulletText, originalLineSets, rawOriginalText) {
    const bulletWords = wordSet(bulletText)
    if (bulletWords.size === 0) {
        const clean = String(bulletText || "").trim().toLowerCase()
        return clean && rawOriginalText.toLowerCase().includes(clean) ? "kept" : "rewritten"
    }

    let best = 0
    for (const lineSet of originalLineSets) {
        const sim = jaccardSimilarity(bulletWords, lineSet)
        if (sim > best) best = sim
        if (best >= 0.75) return "kept"
    }
    return "rewritten"
}

/**
 * Build a deterministic changeMap comparing generated structured resume content
 * against the original resume text and user selections.
 */
function buildChangeMap({ content, originalText = "", confirmedSkills = [], summaryLabel = "" }) {
    const rawOriginal = String(originalText || "")
    const parsedOriginal = normalizeTokens(rawOriginal)

    // Split originalText on newlines and bullet characters for per-line Jaccard comparison
    const originalLineSets = rawOriginal
        .split(/[\n\r•◦▪]+/)
        .map(line => line.replace(/^\s*[-*]\s+/, "").trim())
        .filter(Boolean)
        .map(wordSet)
        .filter(set => set.size > 0)

    const confirmedList = Array.isArray(confirmedSkills)
        ? confirmedSkills.map(s => String(s || "").trim()).filter(Boolean)
        : []
    const confirmedLowerSet = new Set(confirmedList.map(s => s.toLowerCase()))

    let rewritten = 0
    let kept = 0
    let skillsAdded = 0

    // 1. Summary — always marked rewritten
    const summary = {
        change: "rewritten",
        label: String(summaryLabel || "Tailored summary").trim()
    }
    if (content?.summary) rewritten++

    // 2. Skills rows — [row][item]
    const skills = (content?.skillsRows || []).map(row => {
        const items = Array.isArray(row?.items) ? row.items : (row?.label ? [row] : [])
        return items.map(item => {
            const terms = String(item?.value || "")
                .split(",")
                .map(t => t.trim())
                .filter(Boolean)

            const addedTerms = []
            for (const term of terms) {
                const isConfirmed = confirmedLowerSet.has(term.toLowerCase()) ||
                    confirmedList.some(c => {
                        const cl = c.toLowerCase()
                        const tl = term.toLowerCase()
                        return cl === tl
                    })
                if (isConfirmed && !containsTerm(parsedOriginal, term)) {
                    addedTerms.push(term)
                }
            }

            if (addedTerms.length > 0) {
                skillsAdded += addedTerms.length
                return { change: "added", terms: addedTerms }
            }
            return { change: "kept", terms: [] }
        })
    })

    // 3. Internships
    const internships = (content?.internships || []).map(org => {
        const bullets = (org?.bullets || []).map(b => {
            const status = classifyBullet(b, originalLineSets, rawOriginal)
            if (status === "kept") kept++
            else rewritten++
            return status
        })
        return { bullets }
    })

    // 4. Projects
    const projects = (content?.projects || []).map(proj => {
        const bullets = (proj?.bullets || []).map(b => {
            const status = classifyBullet(b, originalLineSets, rawOriginal)
            if (status === "kept") kept++
            else rewritten++
            return status
        })
        return { bullets }
    })

    return {
        summary,
        skills,
        internships,
        projects,
        counts: {
            rewritten,
            kept,
            skillsAdded
        }
    }
}

module.exports = {
    buildChangeMap
}
