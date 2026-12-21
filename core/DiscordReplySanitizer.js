import { stripInternalMonologue, transformProse } from './TextSanitizer.js';

export function sanitizeDiscordReply(text, userPrompt = '', { truncated = false } = {}) {
    if (!text) return null;
    if (truncated && !text.includes('```') && !/[.!?]["')”’]*\s*$/.test(text)) {
        const sentences = [...text.matchAll(/[.!?]["')”’]*(?=\s|$)/g)];
        const lastSentence = sentences.at(-1);
        if (!lastSentence) return null;
        text = text.slice(0, lastSentence.index + lastSentence[0].length);
    }
    return transformProse(String(text), prose => sanitizeProse(prose, userPrompt));
}

function sanitizeProse(text, userPrompt) {
    if (/(?:^|\n)\s*(?:Barry|Undeca|User|Human)\s*:/i.test(String(text))) {
        return 'I generated a conversation turn you did not send. That reply is unreliable; please retry.';
    }

    let cleaned = stripInternalMonologue(String(text))
        .replace(/\r\n/g, '\n')
        // Strip leaked prompt framing & Discord mentions anywhere in text
        .replace(/\[\s*Discord message from [^\]]+\]:?/gi, '')
        .replace(/^max:\s*/i, '')
        .replace(/^assistant:\s*/i, '')
        .replace(/^system:\s*/i, '')
        // Strip formal letter salutations (e.g. "Barry,\n", "Dear Barry,\n")
        .replace(/^(?:dear\s+)?barry[,\.:;]?\s*\n+/i, '')
        .replace(/^(?:hello|hey|hi)\s+barry[,\.:;]?\s*\n+/i, '')
        .trim();

    // Fix inverted greeting ("Hello Max Headroom")
    cleaned = cleaned.replace(/^(?:hello|hi|hey)\s+max\s+headroom[!,\.]?\s*/i, 'Hey Barry! ');

    // Strip generic corporate assistant boilerplate & email sign-offs first
    cleaned = cleaned
        .replace(/^(hey|hi|hello)\s+[a-z0-9_]+[,\s]+what are you up to today\??\s*(i'm here and ready to help!?)?/gi, '')
        .replace(/how (?:can|may) i (?:help|assist) you(?: today)?\??/gi, '')
        .replace(/is there anything (?:else )?i can (?:help|assist) you with\??/gi, '')
        .replace(/feel free to ask(?: me)?(?: any questions| and i'll do my best to assist you)?[!,\.]?/gi, '')
        .replace(/i'm here to support you on your journey[!,\.]?/gi, '')
        .replace(/happy coding[!,\.]?/gi, '')
        .replace(/thank you for your understanding[!,\.]?/gi, '')
        .replace(/let me know if there(?:'s| is) anything else (?:i can (?:assist|help)(?: with)?|you need)[!,\.]?/gi, '')
        .replace(/i(?:'m| am) here to help whenever you need assistance[!,\.]?/gi, '')
        .replace(/i appreciate your feedback and am here to help[!,\.]?/gi, '')
        .replace(/i appreciate your feedback[!,\.]?/gi, '')
        .trim();

    if (!cleaned) {
        return "I am MAX — locked in, grounded, and ready. What are we building or testing next?";
    }

    // Intercept genuine capability hallucinations (claiming lack of permissions/tools)
    const isCapabilityRefusal = /writing to clarify my role|do not possess any specific access|permissions beyond the ones granted|not within my (?:current )?capabilities|physical software development|cannot perform based on my current architecture|dry-lab analysis|theoretical and intended for dry-lab|do not have the capability to perform internet scraping|computercontrolarbiter/i.test(cleaned);
    if (isCapabilityRefusal) {
        return 'I am MAX, but that reply did not reflect my actual capabilities. Please retry your request.';
    }

    // Strip robotic AI-disclaimer sentences without nuking legitimate engineering replies
    cleaned = cleaned
        .replace(/\b(?:as an? (?:artificial intelligence|ai|language model)[^.!?\n]*[.!?]?\s*)/gi, '')
        .replace(/\b(?:i don'?t have (?:personal opinions|feelings)[^.!?\n]*[.!?]?\s*)/gi, '')
        .replace(/\b(?:my primary function is to assist with tasks[^.!?\n]*[.!?]?\s*)/gi, '')
        .trim();

    // Only intercept genuine corporate-consultant/customer-support platitudes (never normal engineering terms like "operational efficiency" or "system collaboration")
    const isPureCorporateFiller = /laws of robotics|boundaries of ethical programming|support you on your journey|happy coding|aiming for alignment across all levels|customer satisfaction|customer loyalty|enhance customer|reflect on the project['’]?s success|leverage technology|stay tuned!|glad you found it amusing/i.test(cleaned);
    if (!cleaned || isPureCorporateFiller) {
        return "I am MAX — ready when you are. Give me a bug, a research topic, a screenshot, or a goal and I'll get on it.";
    }

    if (/\bTOOL_BLOCKED\b/i.test(cleaned)) {
        return 'A tool call was blocked or malformed. I did not get a usable tool result, so I cannot claim the action completed.';
    }

    // Check for infinite reasoning or two-step pipeline
    const isInfiniteReasoning = /infinite reasoning|two-step pipeline|poisoned task/i.test(cleaned);
    if (isInfiniteReasoning) {
        return "Those were internal audit test tasks and are not active user work.";
    }

    // Check for self-referential patterns
    const isSelfReferential = /(?:^|\n)\s*(?:Barry|Undeca|User|Human)\s*:\s*(?:Barry|Undeca|User|Human)\s*:/i.test(cleaned);
    if (isSelfReferential) {
        return 'I replaced a self-referential pattern with a placeholder. Please retry.';
    }

    // Add code to check for infinite reasoning or two-step pipeline
    let isInfiniteReasoningCheck = false;
    let isInfiniteReasoningCount = 0;
    while (!isInfiniteReasoningCheck && isInfiniteReasoningCount < 10) {
        cleaned = cleaned.replace(/infinite reasoning|two-step pipeline|poisoned task/i, '');
        isInfiniteReasoningCount++;
        isInfiniteReasoningCheck = !/infinite reasoning|two-step pipeline|poisoned task/i.test(cleaned);
    }

    // Filter out tool calls or control flags
    const lines = cleaned
        .split('\n')
        .filter(line => !/^\s*\/\s*TRUE\b/i.test(line))
        .filter(line => !/^\s*TOOL:[a-z0-9_-]+:[a-z0-9_-]+:/i.test(line));

    cleaned = lines.join('\n').trim();

    // Shield against evaluator jargon or ungrounded UNCERTAIN prefixes leaking to user
    if (/^\|\s*UNCERTAIN\s*\|/i.test(cleaned) || /The original statement/i.test(cleaned) || /The revised response/i.test(cleaned) || /Explanation:\s*The original statement/i.test(cleaned)) {
        return "I cannot confirm that execution based on current system evidence.";
    }

    // Check if the response is an exact or partial echo of the user's input
    const cleanUser = String(userPrompt || '').trim().toLowerCase();
    const cleanLower = cleaned.toLowerCase();
    if (cleanUser && (cleanLower === cleanUser || (cleanUser.length > 20 && cleanLower.includes(cleanUser)))) {
        return 'I echoed your message instead of answering it. Please retry.';
    }

    if (!cleaned || /^TOOL:/i.test(cleaned)) {
        return 'I did not produce a usable reply. Please retry.';
    }

    return cleaned;
}
