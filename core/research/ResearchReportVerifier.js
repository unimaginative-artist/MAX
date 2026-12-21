// ═══════════════════════════════════════════════════════════════════════════
// ResearchReportVerifier.js — Markdown report generator & disk citation verifier
// Strictly separates Verified Findings, Interpretations, Conflicting Evidence,
// Unanswered Questions, Source Limitations, and Recommended Next Research Steps.
// Reopens the saved Markdown file from disk and verifies every [S#] and URL
// citation against SQLite execution receipts (fail-closed).
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';

export const REQUIRED_REPORT_SECTIONS = Object.freeze([
    '## Verified Findings',
    '## Interpretations',
    '## Conflicting Evidence',
    '## Unanswered Questions',
    '## Source Limitations',
    '## Recommended Next Research Steps'
]);

/**
 * Build a deterministic, evidence-only Markdown report from SQLite ground truth.
 */
export function buildResearchReportMarkdown({
    job,
    sources = [],
    claims = [],
    contradictions = [],
    receipts = [],
    llmSynthesis = null
}) {
    const readSources = sources.filter(s => s.status === 'read' && s.sourceRef);
    const skippedSources = sources.filter(s => ['skipped', 'duplicate', 'blocked'].includes(s.status));
    const failedSources = sources.filter(s => s.status === 'failed');
    const hostileSources = readSources.filter(s => s.securityVerdict === 'hostile' || s.securityVerdict === 'suspicious');

    const findings = claims.filter(c => ['finding', 'figure', 'date', 'definition'].includes(c.category));
    const limitations = claims.filter(c => c.category === 'limitation');
    const questions = claims.filter(c => c.category === 'question');

    const lines = [
        `# Research Report: ${job.topic}`,
        '',
        `- **Job ID:** \`${job.id}\``,
        `- **Question:** ${job.question}`,
        `- **Status:** \`${job.status}\``,
        `- **Date Range Scope:** \`${job.scope?.dateRange || 'any'}\``,
        `- **Allowed Domains:** ${job.scope?.allowedDomains?.length ? job.scope.allowedDomains.map(d => `\`${d}\``).join(', ') : '`all public non-private domains`'}`,
        `- **Sources Read:** ${readSources.length} | **Skipped/Blocked/Duplicate:** ${skippedSources.length} | **Failed:** ${failedSources.length}`,
        `- **Bytes Downloaded:** ${job.bytesDownloaded || 0} / ${job.scope?.downloadLimitBytes || 0}`,
        ...(llmSynthesis?.executiveSummary ? ['', `> **Executive Summary:** ${String(llmSynthesis.executiveSummary).replace(/\s+/g, ' ').trim()}`] : []),
        '',
        '## Verified Findings',
        ''
    ];

    if (findings.length > 0) {
        for (const f of findings.slice(0, 24)) {
            const tag = f.category !== 'finding' ? `*(${f.category})* ` : '';
            lines.push(`- ${tag}${f.claim_text || f.claimText} [${f.source_ref || f.sourceRef}]`);
        }
    } else if (readSources.length > 0) {
        for (const s of readSources) {
            const snippet = String(s.extractedText || '').replace(/\s+/g, ' ').trim().slice(0, 220);
            lines.push(`- Retrieved source "${s.title || s.domain}" (${s.publishedDate || 'date unspecified'}): ${snippet || 'No extractable text'} [${s.sourceRef}]`);
        }
    } else {
        lines.push('- No verified findings were retrieved from approved sources.');
    }

    lines.push('', '## Interpretations', '');
    if (llmSynthesis?.interpretations?.length) {
        for (const item of llmSynthesis.interpretations) {
            lines.push(`- ${item}`);
        }
    } else if (readSources.length === 0) {
        lines.push('- No interpretation can be grounded because zero sources were successfully read.');
    } else {
        const domainCount = new Set(readSources.map(s => s.domain)).size;
        lines.push(`- Across ${readSources.length} retrieved source(s) from ${domainCount} domain(s), ${findings.length} structured evidence statement(s) were extracted directly from source text (${readSources.map(s => `[${s.sourceRef}]`).join(', ')}).`);
        if (contradictions.length > 0) {
            lines.push(`- Evidence is not uniform: ${contradictions.length} contradiction(s) were detected across retrieved sources and require caution before drawing a single conclusion.`);
        } else {
            lines.push('- No direct polarity or numerical contradictions were detected among the retrieved excerpts, though absence of contradiction does not prove consensus outside the retrieved sample.');
        }
    }

    lines.push('', '## Conflicting Evidence', '');
    if (contradictions.length > 0) {
        for (const c of contradictions) {
            lines.push(`- **${c.topic_key || c.topicKey || 'Disagreement'}:** ${c.summary}`);
            lines.push(`  - Source [${c.source_a || c.sourceA}]: "${c.claim_a || c.claimA}"`);
            lines.push(`  - Source [${c.source_b || c.sourceB}]: "${c.claim_b || c.claimB}"`);
        }
    } else {
        lines.push('- No direct contradictions were detected among the retrieved sources.');
    }

    lines.push('', '## Unanswered Questions', '');
    if (questions.length > 0) {
        for (const q of questions.slice(0, 10)) {
            lines.push(`- ${q.claim_text || q.claimText} [${q.source_ref || q.sourceRef}]`);
        }
    }
    if (readSources.length < (job.scope?.pageLimit || 1)) {
        lines.push(`- Coverage was bounded to ${readSources.length} read source(s) (limit: ${job.scope?.pageLimit || 0}); additional primary studies or datasets may exist outside the fetched set.`);
    }
    if (contradictions.length > 0) {
        lines.push('- Which methodology, sample size, or study timeframe accounts for the conflicting results listed above?');
    }
    if (questions.length === 0 && readSources.length >= (job.scope?.pageLimit || 1) && contradictions.length === 0) {
        lines.push('- Long-term replication and independent primary dataset verification remain open unless explicitly confirmed in cited sources.');
    }

    lines.push('', '## Source Limitations', '');
    if (limitations.length > 0) {
        for (const lim of limitations.slice(0, 10)) {
            lines.push(`- ${lim.claim_text || lim.claimText} [${lim.source_ref || lim.sourceRef}]`);
        }
    }
    if (hostileSources.length > 0) {
        lines.push(`- Prompt-injection / hostile instruction text was detected and neutralized as untrusted data in: ${hostileSources.map(s => `[${s.sourceRef}] (${s.securityVerdict})`).join(', ')}.`);
    }
    if (skippedSources.length > 0) {
        const reasons = [...new Set(skippedSources.map(s => s.skipReason || s.status))].slice(0, 6);
        lines.push(`- ${skippedSources.length} candidate URL(s) were skipped/blocked/deduplicated (${reasons.join(', ')}).`);
    }
    if (failedSources.length > 0) {
        lines.push(`- ${failedSources.length} fetch attempt(s) failed (${failedSources.slice(0, 4).map(s => `${s.domain}: ${s.skipReason || 'error'}`).join('; ')}).`);
    }
    if (limitations.length === 0 && hostileSources.length === 0 && skippedSources.length === 0 && failedSources.length === 0) {
        lines.push('- All conclusions are strictly bounded to the retrieved sources and their publication dates.');
    }

    lines.push('', '## Recommended Next Research Steps', '');
    if (readSources.length === 0) {
        lines.push('- Broaden the search queries or relax domain restrictions, then re-run the research job.');
    } else if (contradictions.length > 0) {
        lines.push('- Inspect the primary methodology, cohort size, and funding/conflict disclosures of the conflicting sources to resolve the disagreement.');
    } else {
        lines.push('- Expand the search to additional peer-reviewed primary studies, systematic reviews, or raw datasets to triangulate the retrieved findings.');
    }
    if (job.nextAction) {
        lines.push(`- Next action: ${job.nextAction}`);
    }

    lines.push('', '## Sources & Execution Receipts', '');
    if (readSources.length === 0) {
        lines.push('- None (0 sources read).');
    } else {
        for (const s of readSources) {
            const datePart = s.publishedDate ? ` (${s.publishedDate})` : '';
            lines.push(`- [${s.sourceRef}] ${s.title || s.domain}${datePart} — ${s.canonicalUrl} (HTTP ${s.httpStatus || 200}, ${s.bytesDownloaded || 0} bytes, security: ${s.securityVerdict || 'clean'})`);
        }
    }

    const searchReceipts = receipts.filter(r => r.action === 'search');
    lines.push('', `> Execution ledger: ${searchReceipts.length} search receipt(s), ${receipts.filter(r => r.action === 'fetch').length} fetch receipt(s).`);

    return `${lines.join('\n')}\n`;
}

/**
 * Reopen the saved Markdown report from disk and strictly verify:
 * 1. File exists and is non-empty.
 * 2. All 6 required sections are present.
 * 3. Every [S#] citation maps to a real `read` source with a `fetch` `ok` receipt.
 * 4. Every https?:// URL in the report belongs to a receipt-verified `read` source.
 */
export function verifySavedReport(reportPath, { sources = [], receipts = [] } = {}) {
    const errors = [];
    if (!reportPath || !fs.existsSync(reportPath)) {
        return { verified: false, errors: ['Report file does not exist on disk'], checkedCitations: 0, checkedUrls: 0 };
    }

    const content = fs.readFileSync(reportPath, 'utf8');
    if (!content.trim()) {
        return { verified: false, errors: ['Report file is empty'], checkedCitations: 0, checkedUrls: 0 };
    }

    for (const heading of REQUIRED_REPORT_SECTIONS) {
        if (!content.includes(heading)) {
            errors.push(`Missing required section: ${heading}`);
        }
    }

    const okFetchTargets = new Set(
        receipts
            .filter(r => r.action === 'fetch' && r.outcome === 'ok')
            .map(r => r.target)
    );

    const validRefs = new Map();
    const validUrls = new Set();
    for (const s of sources) {
        if (s.status === 'read' && s.sourceRef) {
            const hasReceipt = okFetchTargets.has(s.canonicalUrl) || okFetchTargets.has(s.url);
            if (hasReceipt) {
                validRefs.set(s.sourceRef, s.canonicalUrl);
                validUrls.add(s.canonicalUrl);
                if (s.url) validUrls.add(s.url);
            }
        }
    }

    // Extract every [S<number>] citation from disk content
    const citedRefs = [...new Set((content.match(/\[S\d+\]/g) || []).map(m => m.slice(1, -1)))];
    for (const ref of citedRefs) {
        if (!validRefs.has(ref)) {
            errors.push(`Unverified or unreceipted citation: [${ref}]`);
        }
    }

    // If sources were read, report must cite at least one verified source
    if (validRefs.size > 0 && citedRefs.length === 0) {
        errors.push('Report contains zero [S#] citations despite having read sources');
    }

    // Extract every URL from disk content and verify it matches a receipt-proven read source
    const urlMatches = content.match(/https?:\/\/[^\s)>\]"']+/g) || [];
    const checkedUrls = [...new Set(urlMatches.map(u => u.replace(/[.,;:]+$/, '')))];
    for (const u of checkedUrls) {
        if (!validUrls.has(u)) {
            errors.push(`Unverified URL in report not backed by fetch receipt: ${u}`);
        }
    }

    return {
        verified: errors.length === 0,
        errors,
        checkedCitations: citedRefs.length,
        checkedUrls: checkedUrls.length
    };
}
