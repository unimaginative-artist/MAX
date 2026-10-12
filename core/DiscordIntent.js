// Keep action routing separate from conversational questions. A request to do
// work must enter the execution path; a question about work stays in chat.
export function isDiscordExecutionRequest(content) {
    const text = String(content || '').trim();
    if (!text) return false;
    if (/^(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:show|tell|explain|teach|describe)\b[\s\S]{0,30}\b(?:how|why)\b/i.test(text)) return false;
    const action = '(?:fix|repair|improve|upgrade|optimize|patch|debug|implement|build|refactor|run|execute|test|inspect|investigate|analyze|analyse|audit|trace|research|scan|search|find|read|check|list|show|deploy|create|write|edit|update|review|continue|finish|complete|scrape|crawl|browse|lookup|look\\s+up|look\\s+into|reverse\\s+engineer|decompile|compile|gather|synthesize|extract|track|monitor)';
    if (new RegExp(`^(?:please\\s+)?${action}\\b`, 'i').test(text)) return true;
    if (new RegExp(`\\b(?:can|could|would|will)\\s+you\\s+(?:please\\s+|just\\s+)?${action}\\b`, 'i').test(text)) return true;
    if (new RegExp(`\\b(?:i need you to|i want you to|i'?d like (?:for )?you to|please go ahead and)\\s+(?:try (?:to|and)\\s+)?${action}\\b`, 'i').test(text)) return true;
    if (/^(?:go ahead and|take a look at|work on)\b/i.test(text)) return true;
    if (/^(?:please\s+)?make\b[\s\S]+\b(?:work|working|functional|function|faster|reliable|robust)\b/i.test(text)) return true;
    if (/\b(?:scrape\s+(?:the\s+)?(?:internet|web)|look\s+(?:it\s+)?up\s+(?:on\s+the\s+(?:internet|web)|online))\b/i.test(text)) return true;
    if (/^(?:web\s+scraping|web\s+search|internet\s+scraping|data\s+compiling)\b/i.test(text)) return true;
    return false;
}

export function executionModeFor(content) {
    const text = String(content || '');
    if (/\b(?:fix|repair|improve|upgrade|optimize|patch|implement|build|refactor|create|write|edit|update|deploy|make|compile)\b/i.test(text)) return 'modify';
    if (/\b(?:inspect|investigate|analy[sz]e|audit|trace|research|scan|search|find|read|check|list|show|review|scrape|crawl|browse|look\s+up|look\s+into)\b/i.test(text)) return 'inspect';
    return 'general';
}
