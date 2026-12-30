const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    ExternalHyperlink,
    AlignmentType,
    BorderStyle,
    TabStopType,
    TabStopPosition,
    convertInchesToTwip
} = require("docx")

const FONT = "Times New Roman"

function safeUrl(url) {
    if (typeof url !== "string") return null
    const trimmed = url.trim()
    if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) return trimmed
    return null
}

function decodeHtmlEntities(str) {
    if (!str) return ""
    return String(str)
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, " ")
}

function stripTags(html) {
    return decodeHtmlEntities(String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
}

function sectionHeading(title) {
    return new Paragraph({
        spacing: { before: 140, after: 70 },
        border: {
            bottom: {
                color: "000000",
                space: 2,
                style: BorderStyle.SINGLE,
                size: 6
            }
        },
        children: [
            new TextRun({
                text: String(title || "").toUpperCase(),
                bold: true,
                font: FONT,
                size: 23, // 11.5pt
                color: "000000"
            })
        ]
    })
}

function bulletParagraph(text) {
    return new Paragraph({
        bullet: { level: 0 },
        spacing: { before: 20, after: 35, line: 276 },
        children: [
            new TextRun({
                text: String(text || ""),
                font: FONT,
                size: 20, // 10pt
                color: "000000"
            })
        ]
    })
}

function extractEducationFromHtml(html) {
    if (!html) return []
    const eduSectionMatch = html.match(/<div class="section-title">\s*Education\s*<\/div>([\s\S]*?)<\/div>\s*<div class="section">/i)
    if (!eduSectionMatch) return []
    const block = eduSectionMatch[1]
    const rows = []
    const rowRe = /<div class="edu-row">([\s\S]*?)<\/div>\s*<div class="edu-sub">([\s\S]*?)<\/div>/gi
    let m
    while ((m = rowRe.exec(block)) !== null) {
        const leftMatch = m[1].match(/class="left"[^>]*>([\s\S]*?)<\/span>/i)
        const rightMatch = m[1].match(/class="right"[^>]*>([\s\S]*?)<\/span>/i)
        const subSpans = [...m[2].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)].map(s => stripTags(s[1]))
        rows.push({
            school: leftMatch ? stripTags(leftMatch[1]) : "",
            date: rightMatch ? stripTags(rightMatch[1]) : "",
            degree: subSpans[0] || "",
            grade: subSpans[1] || ""
        })
    }
    return rows
}

function buildDocxFromStructuredContent(content, html) {
    const children = []

    // 1. Header — Name
    children.push(
        new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 50 },
            children: [
                new TextRun({
                    text: String(content.name || ""),
                    bold: true,
                    font: FONT,
                    size: 40, // 20pt
                    color: "000000"
                })
            ]
        })
    )

    // Contact line
    const contactRuns = []
    const pushSep = () => {
        if (contactRuns.length > 0) {
            contactRuns.push(new TextRun({ text: " — ", font: FONT, size: 20, color: "000000" }))
        }
    }

    if (content.email) {
        pushSep()
        const mailHref = safeUrl(`mailto:${content.email}`)
        if (mailHref) {
            contactRuns.push(new ExternalHyperlink({
                link: mailHref,
                children: [new TextRun({ text: content.email, font: FONT, size: 20, color: "000000" })]
            }))
        } else {
            contactRuns.push(new TextRun({ text: content.email, font: FONT, size: 20, color: "000000" }))
        }
    }
    if (content.phone) {
        pushSep()
        contactRuns.push(new TextRun({ text: content.phone, font: FONT, size: 20, color: "000000" }))
    }
    if (content.githubUrl) {
        pushSep()
        const gh = safeUrl(content.githubUrl)
        if (gh) {
            contactRuns.push(new ExternalHyperlink({
                link: gh,
                children: [new TextRun({ text: "GitHub", font: FONT, size: 20, color: "000000" })]
            }))
        } else {
            contactRuns.push(new TextRun({ text: "GitHub", font: FONT, size: 20, color: "000000" }))
        }
    }
    if (content.linkedinUrl) {
        pushSep()
        const li = safeUrl(content.linkedinUrl)
        if (li) {
            contactRuns.push(new ExternalHyperlink({
                link: li,
                children: [new TextRun({ text: "LinkedIn", font: FONT, size: 20, color: "000000" })]
            }))
        } else {
            contactRuns.push(new TextRun({ text: "LinkedIn", font: FONT, size: 20, color: "000000" }))
        }
    }

    if (contactRuns.length > 0) {
        children.push(
            new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 100 },
                children: contactRuns
            })
        )
    }

    // 2. Summary
    if (content.summary) {
        children.push(sectionHeading("Summary"))
        children.push(
            new Paragraph({
                spacing: { before: 20, after: 60, line: 276 },
                children: [
                    new TextRun({
                        text: String(content.summary),
                        font: FONT,
                        size: 20,
                        color: "000000"
                    })
                ]
            })
        )
    }

    // 3. Education (extracted from rendered HTML if available)
    const eduRows = extractEducationFromHtml(html)
    if (eduRows.length > 0) {
        children.push(sectionHeading("Education"))
        for (const row of eduRows) {
            children.push(
                new Paragraph({
                    tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
                    spacing: { before: 30, after: 15 },
                    children: [
                        new TextRun({ text: row.school, bold: true, font: FONT, size: 21, color: "000000" }),
                        new TextRun({ text: `\t${row.date}`, font: FONT, size: 20, color: "000000" })
                    ]
                })
            )
            if (row.degree || row.grade) {
                children.push(
                    new Paragraph({
                        tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
                        spacing: { before: 0, after: 45 },
                        children: [
                            new TextRun({ text: row.degree, font: FONT, size: 20, color: "000000" }),
                            new TextRun({ text: `\t${row.grade}`, font: FONT, size: 20, color: "000000" })
                        ]
                    })
                )
            }
        }
    }

    // 4. Technical Skills
    const skillsRows = Array.isArray(content.skillsRows) ? content.skillsRows : []
    if (skillsRows.length > 0) {
        children.push(sectionHeading("Technical Skills"))
        for (const row of skillsRows) {
            const items = Array.isArray(row.items) ? row.items : (row.label ? [row] : [])
            const runs = []
            items.forEach((item, idx) => {
                if (idx > 0) {
                    runs.push(new TextRun({ text: "    ", font: FONT, size: 20, color: "000000" }))
                }
                if (item.label) {
                    runs.push(new TextRun({ text: `${item.label}: `, bold: true, font: FONT, size: 20, color: "000000" }))
                }
                if (item.value) {
                    runs.push(new TextRun({ text: String(item.value), font: FONT, size: 20, color: "000000" }))
                }
            })
            if (runs.length > 0) {
                children.push(new Paragraph({ spacing: { before: 20, after: 30 }, children: runs }))
            }
        }
    }

    // 5. Internships
    const internships = Array.isArray(content.internships) ? content.internships : []
    if (internships.length > 0) {
        children.push(sectionHeading("Internships"))
        for (const org of internships) {
            if (org.organisation) {
                children.push(
                    new Paragraph({
                        spacing: { before: 40, after: 25 },
                        children: [
                            new TextRun({ text: String(org.organisation), bold: true, font: FONT, size: 21, color: "000000" })
                        ]
                    })
                )
            }
            for (const b of (org.bullets || [])) {
                if (b && String(b).trim()) children.push(bulletParagraph(b))
            }
        }
    }

    // 6. Projects
    const projects = Array.isArray(content.projects) ? content.projects : []
    if (projects.length > 0) {
        children.push(sectionHeading("Projects"))
        for (const p of projects) {
            children.push(
                new Paragraph({
                    tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
                    spacing: { before: 50, after: 25 },
                    children: [
                        new TextRun({ text: String(p.name || ""), bold: true, font: FONT, size: 21, color: "000000" }),
                        ...(p.stack ? [new TextRun({ text: `\t${String(p.stack)}`, bold: true, font: FONT, size: 19, color: "000000" })] : [])
                    ]
                })
            )
            for (const b of (p.bullets || [])) {
                if (b && String(b).trim()) children.push(bulletParagraph(b))
            }
        }
    }

    // 7. Certifications
    if (content.certifications && String(content.certifications).trim()) {
        children.push(sectionHeading("Certifications"))
        children.push(
            new Paragraph({
                spacing: { before: 20, after: 50, line: 276 },
                children: [
                    new TextRun({ text: String(content.certifications), font: FONT, size: 20, color: "000000" })
                ]
            })
        )
    }

    // 8. Coding Profiles
    if (content.codingProfiles && String(content.codingProfiles).trim()) {
        children.push(sectionHeading("Coding Profiles"))
        children.push(
            new Paragraph({
                spacing: { before: 20, after: 40 },
                children: [
                    new TextRun({ text: String(content.codingProfiles), font: FONT, size: 20, color: "000000" })
                ]
            })
        )
    }

    return new Document({
        sections: [
            {
                properties: {
                    page: {
                        size: { width: 11906, height: 16838 }, // A4
                        margin: {
                            top: convertInchesToTwip(0.55),
                            bottom: convertInchesToTwip(0.55),
                            left: convertInchesToTwip(0.65),
                            right: convertInchesToTwip(0.65)
                        }
                    }
                },
                children
            }
        ]
    })
}

function buildDocxFromHtmlFallback(html) {
    const clean = String(html || "")
        .replace(/<head[\s\S]*?<\/head>/gi, "")
        .replace(/<style[\s\S]*?<\/style>/gi, "")

    const children = []
    const nameMatch = clean.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
    if (nameMatch) {
        children.push(
            new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 80 },
                children: [new TextRun({ text: stripTags(nameMatch[1]), bold: true, font: FONT, size: 40 })]
            })
        )
    }

    const body = clean.replace(/<h1[^>]*>[\s\S]*?<\/h1>/i, "")
    const blockRe = /<(div class="section-title"|li|p|div class="(?:contact|edu-row|edu-sub|skills-row|org-title|project-header|certs|coding)")[^>]*>([\s\S]*?)<\/(?:div|li|p)>/gi
    let m
    while ((m = blockRe.exec(body)) !== null) {
        const tagInfo = m[1].toLowerCase()
        const text = stripTags(m[2])
        if (!text) continue
        if (tagInfo.includes("section-title")) {
            children.push(sectionHeading(text))
        } else if (tagInfo === "li") {
            children.push(bulletParagraph(text))
        } else {
            children.push(
                new Paragraph({
                    spacing: { before: 20, after: 40 },
                    children: [new TextRun({ text, font: FONT, size: 20 })]
                })
            )
        }
    }

    if (children.length === 0) {
        const plain = stripTags(clean)
        children.push(new Paragraph({ children: [new TextRun({ text: plain, font: FONT, size: 20 })] }))
    }

    return new Document({
        sections: [{
            properties: {
                page: {
                    size: { width: 11906, height: 16838 },
                    margin: {
                        top: convertInchesToTwip(0.55),
                        bottom: convertInchesToTwip(0.55),
                        left: convertInchesToTwip(0.65),
                        right: convertInchesToTwip(0.65)
                    }
                }
            },
            children
        }]
    })
}

async function generateDocxFromResume(content, html) {
    const doc = content
        ? buildDocxFromStructuredContent(content, html)
        : buildDocxFromHtmlFallback(html)
    const buffer = await Packer.toBuffer(doc)
    return Buffer.from(buffer)
}

module.exports = {
    generateDocxFromResume
}

