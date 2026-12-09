// ═══════════════════════════════════════════════════════════════════════════
// ContextFit.js — keep a chat history inside the model's context window
//
// Ollama does not reject a prompt that is longer than num_ctx: it cuts tokens
// from the FRONT ("truncating input prompt" in the Ollama log). For MAX's
// agentic loop the front is the system prompt (tool protocol) and the task, so
// a long tool session silently made the model forget what it was doing and how
// to call tools. fitMessages() shrinks the MIDDLE of the history instead:
//   1. messages[0] and messages[1] (system prompt and task) are never cut;
//   2. older tool feedback and older replies are shortened, oldest first;
//   3. if that is not enough, the oldest middle messages are dropped;
//   4. as a last resort the newest message is clipped.
// Every cut is marked in the text; nothing is removed silently.
// ═══════════════════════════════════════════════════════════════════════════

// Rough token estimate for local models: digits are often a token each, other
// text about 3 characters per token. Deliberately pessimistic (Qwen/Gemma
// tokenizers average closer to 3.5-4 characters per token on English and code).
export function estimateTokens(text) {
    const s = String(text ?? '');
    const digits = (s.match(/\d/g) || []).length;
    return Math.ceil((s.length - digits) / 3 + digits);
}

const PER_MESSAGE = 4;
const cost = (m) => estimateTokens(m.content) + PER_MESSAGE;

const ELIDED_RESULT = '\n...[older tool output elided to fit the context window]';
const ELIDED_REPLY  = '\n...[rest of an earlier reply elided to fit the context window]';
const CLIPPED_LAST  = '\n...[clipped to fit the context window]';

/**
 * @param {Array<{role: string, content: string}>} messages
 * @param {number} budget  token budget for the prompt (num_ctx - num_predict - margin)
 * @returns {{ messages: Array<{role, content}>, fitted: boolean, estimate: number }}
 */
export function fitMessages(messages, budget) {
    const msgs = (messages || []).map(m => ({ ...m, content: String(m.content ?? '') }));
    let total = msgs.reduce((a, m) => a + cost(m), 0);
    if (total <= budget || msgs.length <= 2) return { messages: msgs, fitted: false, estimate: total };

    // 2. Shorten older middle messages, oldest first (keep the newest whole).
    for (let i = 2; i < msgs.length - 1 && total > budget; i++) {
        const m = msgs[i];
        let short = null;
        if (m.role === 'user' && m.content.length > 600) short = m.content.slice(0, 300) + ELIDED_RESULT;
        else if (m.role === 'assistant' && m.content.length > 400) short = m.content.slice(0, 200) + ELIDED_REPLY;
        if (short) { total -= cost(m) - cost({ content: short }); m.content = short; }
    }

    // 3. Drop the oldest middle messages (never 0, 1 or the newest).
    let dropped = 0;
    while (total > budget && msgs.length > 3) {
        total -= cost(msgs[2]);
        msgs.splice(2, 1);
        dropped++;
    }
    if (dropped) {
        const note = { role: 'user', content: `[${dropped} earlier message(s) removed to fit the context window]` };
        msgs.splice(2, 0, note);
        total += cost(note);
    }

    // 4. Last resort: clip the newest message from the end until the prompt fits.
    const last = msgs[msgs.length - 1];
    if (total > budget && msgs.length > 2) {
        const rest = total - cost(last);
        let keep = last.content.length;
        while (keep > 200 && rest + cost({ content: last.content.slice(0, keep) + CLIPPED_LAST }) > budget) {
            keep = Math.max(200, keep - Math.max(20, Math.ceil(keep * 0.05)));
        }
        last.content = last.content.slice(0, keep) + CLIPPED_LAST;
        total = rest + cost(last);
    }

    return { messages: msgs, fitted: true, estimate: total };
}
