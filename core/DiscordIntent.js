// Keep action routing separate from conversational questions. A request to do
// work must enter the execution path; a question about work or a live web lookup stays in chat (with inline web search/scrape).
const LOCAL_TARGET_RE = /(?:\b(?:codebase|soma|repo|repository|test suite|unit test)\b|(?<![\w\/:.@-])(?:core|tools|server|arbiters)\/[\w.-]+|(?<![\w\/:.@-])(?:[\w.-]+\/)*[\w-]+\.(?:js|mjs|cjs|ts)\b|\bgit\s+(?:log|diff|status|commit|branch)\b)/i;
function hasLocalTarget(text) {
    if (!LOCAL_TARGET_RE.test(text)) return false;
    // Strip pathless framework names like "Node.js" or "React.js" unless paired with real repo targets
    const cleaned = String(text || '').replace(/(?<![\w\/.-])(?:node|react|next|vue|nuxt|express|three|discord|electron|nest|d3|chart|alpine|htmx|bun|deno)\.(?:js|ts)\b/gi, '');
    return LOCAL_TARGET_RE.test(cleaned);
}

export function isDiscordGreeting(content) {
    return /^(?:test|hello|hi|hey|yo|ping|pong|awake|u awake|you awake|are you awake|sup|what'?s up|what'?s good|wassup|howdy|good morning|morning|evening)(?:[ ,]+(?:max(?:well)?|buddy|man|dude))?[.!?]*$/i.test(content.trim());
}

export function isDiscordSignOff(content) {
    return /^(?:(?:no problem|all good)[, ]+)?(?:(?:good\s*night|night)(?:[, ]+(?:max|buddy))?|(?:i['’]?m\s+)?(?:headed|heading|going|off)\s+to\s+bed(?:\s+(?:anyway|anyhow|now))?)[.!]*$/i.test(content.trim());
}

export function isDiscordScheduleRequest(content) {
    const text = String(content || '').trim();
    if (!text) return false;

    // 1. Listing / checking existing schedules, watchers, or reminders
    if (/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:list|show|view|get|check|what\s+are|what'?s)\s+(?:all\s+|the\s+|my\s+|active\s+)?(?:schedules?|cron(?:\s*jobs?)?|watchers?|reminders?|scheduled\s+(?:tasks?|jobs?))\s*[?.!]*$/i.test(text)
        || /^(?:list|show)\s+(?:schedules?|watchers?|reminders?)\b/i.test(text)) {
        return true;
    }

    // 2. Controlling an existing schedule/watcher/reminder
    if (/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:pause|stop|disable|resume|enable|unpause|cancel|delete|remove|unwatch|run)\s+(?:the\s+|my\s+)?(?:schedule|cron\s*job|watcher|reminder)\b/i.test(text)) {
        return true;
    }
    if (/^(?:pause|resume|cancel|delete|unwatch)\s+(?:sched|watch|rem)_[a-z0-9_.:/-]+\b/i.test(text)) {
        return true;
    }

    // 3. One-shot reminders ("remind me in 2 hours...", "remind me at 8:30am...")
    if (/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?remind\s+me\s+(?:in\s+\d+\s*(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i.test(text)) {
        return true;
    }

    // 4. URL change watchers ("watch https://...", "monitor https://...", "track https://...")
    if (/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:watch|monitor|track)\s+https?:\/\/[^\s<>()]+/i.test(text)) {
        return true;
    }

    // 5. Recurring scheduled actions ("every morning at 8am ...", "daily at 09:00 ...", "every 30m ...")
    if (/^(?:please\s+)?(?:every\s+(?:day|morning|afternoon|evening|night)\s+at|daily\s+at)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/i.test(text)) {
        return true;
    }
    if (/^(?:please\s+)?every\s+\d+\s*(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)\b[\s,:-]+\S+/i.test(text)) {
        return true;
    }

    return false;
}

export function isDiscordWebLookupRequest(content) {
    const text = String(content || '').trim();
    const WEB_TRIGGER = /\b(?:online|on\s+the\s+(?:internet|web)|(?:search|scrape|crawl|browse)\s+(?:the\s+)?(?:internet|web))\b/i;
    if (!text) return false;
    if (isDiscordScheduleRequest(text)) return false;
    // Do not classify local codebase/SOMA file tasks as generic web lookups
    if (hasLocalTarget(text)) {
        if (!WEB_TRIGGER.test(text)) return false;
    }
    // Check for 'image generation' related terms to avoid misclassification
    if (/\b(?:image\s+generation|(?:generate|render|draw|paint)\s+(?:an?\s+)?image)\b/i.test(text)) {
        if (!WEB_TRIGGER.test(text)) return false;
    }
    // "look up X online" / "find X online" / "look into X" / "look it up on the internet" are web lookups, not execution requests.
    // This must be tested before the generic scrape/search clause so the intent
    // survives classification and stays in the chat lane with inline web search.
    if (/\b(?:look\s+(?:into|(?:[\w-]+\s+)?up)|find|search|read|check|pull|get|grab)\b[\s\S]*\b(?:online|on\s+the\s+(?:internet|web))\b/i.test(text)) {
        return true;
    }
    if (/\blook\s+into\b/i.test(text) && !hasLocalTarget(text)) {
        return true;
    }
    if (/https?:\/\/[^\s<>()]+/i.test(text) && /\b(?:scrape|crawl|fetch|read|check|summarize|summary|inspect|grab|pull|what'?s)\b/i.test(text)) {
        return true;
    }
    if (!hasLocalTarget(text) && /\b(?:scrape|crawl|fetch|browse)\b/i.test(text)) {
        return true;
    }
    if (/\b(?:scrape\s+(?:the\s+)?(?:internet|web)|search\s+(?:the\s+)?(?:internet|web)|find\s+(?:everything\s+about|online|on\s+the\s+(?:internet|web)))\b/i.test(text)) {
        return true;
    }
    if (/^(?:web\s+scraping|web\s+search|internet\s+scraping|data\s+compiling)\b/i.test(text)) {
        return true;
    }
    return false;
}

export function isDiscordExecutionRequest(content) {
    const text = String(content || '').trim();
    if (!text) return false;
    if (isDiscordScheduleRequest(text)) return false;
    if (/^(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:show|tell|explain|teach|describe)\b[\s\S]{0,30}\b(?:how|why)\b/i.test(text)) return false;
    if (isDiscordWebLookupRequest(text)) return false;
    const action = '(?:fix|repair|improve|upgrade|optimize|patch|debug|implement|build|refactor|run|execute|test|inspect|investigate|analyze|analyse|audit|trace|research|scan|search|find|read|check|list|show|deploy|create|write|edit|update|review|continue|finish|complete)';
    if (new RegExp(`^(?:please\\s+)?${action}\\b`, 'i').test(text)) return true;
    if (new RegExp(`\\b(?:can|could|would|will)\\s+you\\s+(?:please\\s+|just\\s+)?${action}\\b`, 'i').test(text)) return true;
    if (new RegExp(`\\b(?:i need you to|i want you to|i'?d like (?:for )?you to|please go ahead and)\\s+(?:try (?:to|and)\\s+)?${action}\\b`, 'i').test(text)) return true;
    if (new RegExp(`\\b(?:let'?s|lets|we need to|can we)\\s+(?:try (?:to|and)\\s+)?${action}\\b`, 'i').test(text)) return true;
    if (/^(?:go ahead and|take a look at|work on)\b/i.test(text)) return true;
    if (/\b(?:fix\s+(?:this|that|it|the\s+bug|the\s+issue)|work\s+on\s+fixing)\b/i.test(text)) return true;
    if (/^(?:please\s+)?make\b[\s\S]+\b(?:work|working|functional|function|faster|reliable|robust)\b/i.test(text)) return true;
    // Check for 'execute' or 'run' followed by a specific command or file name
    if (/\b(?:execute|run)\b[\s\S]*\b(?:[\w.-]+\/)*[\w-]+\.(?:js|mjs|cjs|ts)\b/i.test(text)) return true;
    // Guard against local file tasks masquerading as web lookups
    if (/^(?:please\s+)?(?:look\s+up|find|search|read|check|list|show|pull|get|grab)\b/i.test(text) && !LOCAL_TARGET_RE.test(text)) return false;
    return false;
}

export function executionModeFor(content) {
    const text = String(content || '');
    if (isDiscordWebLookupRequest(text)) return 'general';
    const isExecution = isDiscordExecutionRequest(text);
    if (!isExecution) return 'general';
    if (/\b(?:scrape|crawl|browse)\b/i.test(text)) return 'inspect';

    if (!isExecution) return 'general';
    if (/\b(?:fix|repair|improve|upgrade|optimize|patch|implement|build|refactor|create|write|edit|update|deploy|make|compile)\b/i.test(text)) return 'modify';
    if (/\b(?:inspect|investigate|analy[sz]e|audit|trace|research|scan|search|find|read|check|list|show|review)\b/i.test(text)) return 'inspect';
    // Prioritize 'general' mode for actions involving 'SOMA' or 'codebase' terms, or safety-critical terms like 'safety' or 'security'
    if (/(?:\b(?:SOMA|codebase|repo|repository|test suite|unit test)\b|(?<![\w\/:.@-])(?:core|tools|server|arbiters)\/[\w.-]+|(?<![\w\/:.@-])(?:[\w.-]+\/)*[\w-]+\.(?:js|mjs|cjs|ts)\b|\bsafety\b|\bsecurity\b)/i.test(text)) return 'general';
    return 'general';
}

const VALID_CATEGORIES = new Set(['greeting', 'signoff', 'schedule', 'web_lookup', 'execution', 'status', 'chat']);
const VALID_MODES = new Set(['general', 'inspect', 'modify']);

/**
 * Structured heuristic classifier returning category, execution mode, and confidence.
 * High-confidence matches avoid an unnecessary LLM round-trip on hot Discord turns.
 */
export function classifyDiscordIntent(content) {
    const text = String(content || '').trim();
    if (!text) return { category: 'chat', mode: 'general', confidence: 0.9, source: 'heuristic' };
    if (isDiscordGreeting(text)) return { category: 'greeting', mode: 'general', confidence: 0.96, source: 'heuristic' };
    if (isDiscordSignOff(text)) return { category: 'signoff', mode: 'general', confidence: 0.96, source: 'heuristic' };
    if (isDiscordScheduleRequest(text)) return { category: 'schedule', mode: 'general', confidence: 0.94, source: 'heuristic' };
    if (isDiscordWebLookupRequest(text)) return { category: 'web_lookup', mode: 'general', confidence: 0.92, source: 'heuristic' };
    if (isDiscordExecutionRequest(text)) {
        return { category: 'execution', mode: executionModeFor(text), confidence: 0.9, source: 'heuristic' };
    }
    if (/\b(?:status|health|subsystems?|quant|soma|jobs?|hows?\s+he\s+doing|how\s+are\s+you)\b/i.test(text) && text.length <= 90) {
        return { category: 'status', mode: 'general', confidence: 0.85, source: 'heuristic' };
    }
    if (text.length <= 40 && !/[/?]|(?:\.(?:js|mjs|cjs|ts|md|py)\b)/i.test(text)) {
        return { category: 'chat', mode: 'general', confidence: 0.8, source: 'heuristic' };
    }
    return { category: 'chat', mode: 'general', confidence: 0.45, source: 'heuristic' };
}

/**
 * Semantic Discord intent classifier: fast deterministic rules first,
 * falling back to fast-tier LLM structured classification when ambiguous.
 */
export async function classifyDiscordIntentWithBrain(content, brain = null, { signal = null, minConfidence = 0.75 } = {}) {
    const heuristic = classifyDiscordIntent(content);
    if (heuristic.confidence >= minConfidence || !brain?._ready || typeof brain?.think !== 'function') {
        return heuristic;
    }

    try {
        const prompt = [
            'Classify this Discord message for an autonomous engineering assistant.',
            'Return ONLY valid JSON: {"category":"chat|status|web_lookup|execution|greeting|signoff","mode":"general|inspect|modify","confidence":0.85}',
            `Message: ${String(content || '').slice(0, 400)}`
        ].join('\n');

        const res = await brain.think(prompt, {
            tier: 'fast',
            temperature: 0.1,
            maxTokens: 90,
            signal
        });
        const raw = typeof res === 'string' ? res : (res?.text || '');
        const match = raw.match(/\{[\s\S]*?\}/);
        if (!match) return { ...heuristic, fallback: true };

        const parsed = JSON.parse(match[0]);
        const category = VALID_CATEGORIES.has(parsed.category) ? parsed.category : heuristic.category;
        const mode = VALID_MODES.has(parsed.mode) ? parsed.mode : heuristic.mode;
        const confidence = Number.isFinite(Number(parsed.confidence))
            ? Math.max(0, Math.min(1, Number(parsed.confidence)))
            : 0.8;

        return { category, mode, confidence, source: 'llm' };
    } catch {
        return { ...heuristic, fallback: true };
    }
}

