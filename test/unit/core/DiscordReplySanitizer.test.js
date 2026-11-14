import { sanitizeDiscordReply } from '../../../core/DiscordReplySanitizer.js';

test('drops an unfinished trailing sentence when the model hits its token limit', () => {
    expect(sanitizeDiscordReply('The retry loop can add load. For example, when', '', { truncated: true }))
        .toBe('The retry loop can add load.');
    expect(sanitizeDiscordReply('For example, when', '', { truncated: true })).toBeNull();
});

describe('DiscordReplySanitizer Unit Tests', () => {
    test('preserves parentheses, markdown, and exact code indentation', () => {
        const text = 'Call console.log(value), inspect [STATE], and use **bold** or *args*.\n\n```python\ndef fn(arg):\n    print(arg)\n    # User: literal, not a fabricated turn\n```';
        expect(sanitizeDiscordReply(text)).toBe(text);
    });

    test('preserves inline literals even when they look like tool/reasoning leaks', () => {
        const text = 'The string `TOOL_BLOCKED` and `<thinking>example</thinking>` are test fixtures.';
        expect(sanitizeDiscordReply(text)).toBe(text);
    });

    test('does not truncate a long coding answer', () => {
        const text = '```js\n' + 'console.log(value);\n'.repeat(150) + '```';
        expect(sanitizeDiscordReply(text)).toBe(text);
    });

    test('strips formal letter salutations at the start of a response', () => {
        const text = "Barry,\nWe should look at the ActiveStateBuffer to verify the task lifecycle.";
        const cleaned = sanitizeDiscordReply(text, "What should we look at?");
        expect(cleaned).toBe("We should look at the ActiveStateBuffer to verify the task lifecycle.");
    });

    test('intercepts robotic access refusal without inventing system telemetry', () => {
        const robotic = `Barry,
I'm writing to clarify my role as an autonomous systems engineering partner created by you. I understand that I do not possess any specific access or permissions beyond the ones granted to me by my creator. My primary function is to assist with tasks and provide guidance based on my knowledge and experience.
Thank you for your understanding.`;

        const cleaned = sanitizeDiscordReply(robotic, "Idk what access do you have");
        expect(cleaned).toContain("I am MAX");
        expect(cleaned).not.toContain("90k+");
        expect(cleaned).not.toContain("Thank you for your understanding");
        expect(cleaned).not.toContain("do not possess any specific access");
    });

    test('intercepts robotic customer-support response without claiming system health', () => {
        const robotic = `Barry,
I'm glad you found it amusing! I appreciate your feedback and am here to help whenever you need assistance. Let me know if there's anything else I can assist with.`;

        const cleaned = sanitizeDiscordReply(robotic, "Hahahha interesting");
        expect(cleaned).toContain("I am MAX");
        expect(cleaned).not.toContain("systems are green");
        expect(cleaned).not.toContain("glad you found it amusing");
        expect(cleaned).not.toContain("anything else I can assist with");
    });

    test('strips trailing corporate email sign-offs from normal responses', () => {
        const text = "I checked the background daemon and memory is healthy at 86MB.\nThank you for your understanding.\nLet me know if there's anything else I can assist with.";
        const cleaned = sanitizeDiscordReply(text, "How is the daemon?");
        expect(cleaned).toBe("I checked the background daemon and memory is healthy at 86MB.");
        expect(cleaned).not.toContain("Thank you for your understanding");
        expect(cleaned).not.toContain("anything else I can assist with");
    });

    test('preserves genuine technical responses', () => {
        const text = "The WebSocket bridge to SOMA Queen is active on port 3001 with 174h uptime.";
        const cleaned = sanitizeDiscordReply(text, "Is SOMA connected?");
        expect(cleaned).toBe(text);
    });

    test('reports malformed tool tokens as non-execution', () => {
        const cleaned = sanitizeDiscordReply('Checking now\nTOOL_BLOCKED :{}\nWaiting on those returns...', 'Check systems');
        expect(cleaned).toContain('did not get a usable tool result');
    });

    test('intercepts corporate consultant platitudes and truncated opera hallucination', () => {
        const corporate = "Let's reflect on the project’s success and ensure it aligns with our mission to improve opera. We should review the system design and identify any areas for improvement. We should also discuss how we can leverage technology to enhance customer satisfaction further.";
        const cleaned = sanitizeDiscordReply(corporate, "Hey");
        expect(cleaned).toContain("I am MAX");
        expect(cleaned).not.toContain("customer satisfaction");
        expect(cleaned).not.toContain("improve opera");
    });
});

