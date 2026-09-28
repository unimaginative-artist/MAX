/**
 * TextSanitizer — strips system-prompt context that LLMs occasionally echo back.
 * Extracted from MAX.js so it can be unit-tested independently.
 */

const LEAK_MARKERS = [
    '\n## Relevant Memories',
    '\nRelevant Memories',
    '\n## Knowledge Base',
    '\nKnowledge Base — retrieved context',
    '\nKnowledge Base â€” retrieved context',
    '\n## System State',
    '\nREADME summary:',
    '\nStack: @',
    '\nMAX — autonomous engineering agent',
    '\nMAX â€” autonomous engineering agent',
    '\n[DRIVE:',
    '\n[ACTIVE BUFFER]',
    '\n### [ACTIVE BUFFER]',
    '\nTension:',
    '\n## Tool Manifest',
    '\n## Active Goals',
    '\n## Running Processes'
];

// Sanitizers may clean prose, never code. Protect fenced blocks and inline
// literals before applying any regex that could alter program semantics.
let codeSequence = 0;
export function transformProse(text, transform) {
    const blocks = [];
    const prefix = `\uE000MAX_CODE_${++codeSequence}_`;
    const masked = String(text).replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]+`/g, block => {
        const token = `${prefix}${blocks.length}\uE001`;
        blocks.push(block);
        return token;
    });
    return transform(masked).replace(new RegExp(`${prefix}(\\d+)\uE001`, 'g'), (_, index) => blocks[Number(index)]);
}

// Strips theatrical stage directions that models produce in companion/muse mode.
// Patterns:
//   **(action)** **(tone)** *(action)* — asterisk-wrapped stage directions
//   **Name:** prefixes — script-style attribution
//   (A slightly hesitant tone) — bare parenthetical mood notes
//   Lines that are pure stage directions (nothing else)
export function stripStageDirections(text = '') {
    if (typeof text !== 'string' || !text) return text;
    return transformProse(text, stripStageDirectionsProse);
}

function stripStageDirectionsProse(text) {

    let out = text
        // Remove **Name:** or *Name:* prefixes at start of line
        .replace(/^\s*\*{1,2}[\w\s]+:\*{0,2}\s*/gm, '')
        // Remove **(stage direction)** blocks
        .replace(/\*{1,2}\([^)]{0,200}\)\*{0,2}/g, '')
        // Remove *(action)* inline
        .replace(/\*[^*\n]{0,120}\*/g, (m) => {
            // keep bold **word** but strip *action* that looks like stage direction
            if (/^[*]{1}[^*]+[*]{1}$/.test(m) && /\b(tone|pause|shift|glance|lean|sigh|chuckle\w*|hesit|frant|measur|confident|subtle|slight|begin|await|deliber|carefully|smil|nod|wink|think|consider)\b/i.test(m)) return '';
            return m;
        })
        // Remove bare parenthetical mood/action lines: (A slight hesitation...)
        .replace(/^\s*\([^)]{0,200}\)\s*$/gm, '')
        // Remove trailing parenthetical asides on a line
        .replace(/\s*\([A-Z][^)]{10,200}\)\s*$/gm, '')
        // Collapse 3+ blank lines down to 2
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    return out;
}

export function hasStageDirectionLeak(text = '') {
    if (typeof text !== 'string' || !text) return false;
    const stripped = stripStageDirections(text);
    return stripped.trim() !== text.trim();
}

/**
 * Strips internal thinking tags, reasoning monologues, simulated user dialogues,
 * raw telemetry dumps, and repeated loops from model output.
 */
export function stripInternalMonologue(text = '') {
    if (typeof text !== 'string' || !text) return text;
    return transformProse(text, stripInternalMonologueProse);
}

function stripInternalMonologueProse(text) {

    let out = text
        // 1. Remove XML reasoning and thinking blocks
        .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
        .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
        .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '')
        .replace(/<reflection>[\s\S]*?<\/reflection>/gi, '')
        .replace(/<thinking>[\s\S]*$/gi, '')
        .replace(/<\/?(?:thinking|thought|reasoning|reflection|ending)>/gi, '')
        .trim();

    // 2. Strip raw telemetry dump blocks
    out = out.replace(/^(?:Target|Job ID|Task Query|Status|Execution Confirmed|Evidence|Last Heartbeat|Heartbeat Age Ms|Current Step|Latest Tool Receipt|Reason):\s*.*$/gim, '').trim();

    // 3. Detect and handle simulated user turns / roleplay scripts
    const startUserMatch = out.match(/^\s*(?:barry|undeca|user|human)\s*:[\s\S]*?\n\s*(?:max|maxwell|assistant)\s*:\s*([\s\S]+)$/i);
    if (startUserMatch) {
        out = startUserMatch[1].trim();
    }

    // Truncate at first subsequent user turn so model never speaks for the user
    const userTurnIdx = out.search(/(?:\n|^)\s*(?:barry|undeca|user|human)\s*:\s*/i);
    if (userTurnIdx !== -1) {
        out = out.slice(0, userTurnIdx).trim();
    }

    // 4. Strip leading attribution prefixes
    out = out.replace(/^(?:\*{0,2}(?:MAX|Maxwell|Assistant)\*{0,2}:\s*)/i, '').trim();

    // 5. Strip enclosing quotes if model generated a quoted utterance
    if (out.startsWith('"') && out.endsWith('"') && out.length > 2) {
        out = out.slice(1, -1).trim();
    }

    // 6. Deduplicate repeated consecutive paragraphs
    const paras = out.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    const seen = new Set();
    const deduped = [];
    for (const p of paras) {
        const norm = p.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (norm.length > 25 && seen.has(norm)) {
            continue;
        }
        seen.add(norm);
        deduped.push(p);
    }
    out = deduped.join('\n\n').trim();

    return out;
}

export function stripLeakedPromptContext(text = '') {
    if (typeof text !== 'string' || !text) return text;

    let out = stripInternalMonologue(text);

    let cut = -1;
    for (const marker of LEAK_MARKERS) {
        const idx = out.indexOf(marker);
        if (idx !== -1 && (cut === -1 || idx < cut)) cut = idx;
    }
    if (cut === -1) {
        for (const marker of LEAK_MARKERS.map(m => m.trimStart())) {
            if (out.startsWith(marker)) return '';
        }
        return out;
    }
    return out.slice(0, cut).trim();
}
