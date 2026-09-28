export function parseReviewVerdict(value, requireRisk = false) {
    const text = typeof value === 'string' ? value : value?.text || value?.response;
    const parsed = typeof text === 'string'
        ? JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || 'null') : value;
    if (!parsed || typeof parsed.approved !== 'boolean') throw new Error('Reviewer did not provide an explicit boolean verdict');
    const explanation = parsed.approved ? parsed.rationale : (parsed.reason || parsed.rationale);
    if (typeof explanation !== 'string' || !explanation.trim()) throw new Error('Reviewer did not explain its verdict');
    if (requireRisk && (!Number.isFinite(parsed.riskSeverity) || parsed.riskSeverity < 0 || parsed.riskSeverity > 1)) {
        throw new Error('Reviewer did not provide a valid risk severity');
    }
    return { ...parsed, approved: parsed.approved && !(parsed.riskSeverity > 0.7) };
}
