import { isDiscordExecutionRequest, isDiscordGreeting, isDiscordSignOff, isDiscordWebLookupRequest, executionModeFor } from '../../../core/DiscordIntent.js';

test.each(['No problem im headed to bed anyhow', 'goodnight, buddy', 'Heading to bed now.'])(
    'recognizes the Discord sign-off %s', text => expect(isDiscordSignOff(text)).toBe(true)
);

describe('Discord greetings', () => {
    test.each(['Whats good buddy', "What's good, buddy?", 'Hey MAX!', 'ping'])(
        'recognizes %s without inference', text => expect(isDiscordGreeting(text)).toBe(true)
    );

    test.each(['Test the API', 'Hey, fix the timeout', 'What’s good about Gemma?'])(
        'leaves %s to normal routing', text => expect(isDiscordGreeting(text)).toBe(false)
    );
});

describe('Discord execution routing', () => {
    test.each([
        'Build a neocortex prototype',
        'Can you just build it?',
        "I'd like for you to try and build the neocortex",
        'Can you analyze SOMA’s codebase and look for gaps?',
        'No questions, can you just build it?',
        "Let's fix the timeout in DiscordTool.js",
        'We need to fix this bug: gateway dropped',
        'Can we repair the connection?',
        'Work on fixing the test',
        'Build the system',
        'Fix the issue',
        'Repair the tool'
    ])('routes a request to do work: %s', request => {
        expect(isDiscordExecutionRequest(request)).toBe(true);
    });

    test.each([
        'How does the neocortex work?',
        'What tools do you have?',
        'Is it possible to build a neocortex?',
        'Could you explain how to build the neocortex?',
        'I am having SOMA run a trading backtest',
        'Tell me about your architecture',
        'How does your self improvement cycle work?'
    ])('keeps a question or report in chat: %s', request => {
        expect(isDiscordExecutionRequest(request)).toBe(false);
    });

    test('classifies building as a modification and analysis as inspection', () => {
        expect(executionModeFor('Can you build it?')).toBe('modify');
        expect(executionModeFor('Can we repair the connection?')).toBe('modify');
        expect(executionModeFor('Analyze the codebase')).toBe('inspect');
    });

    test.each([
        'scrape https://example.com',
        'scrape the web for AI agents',
        'scrape hacker news for Node.js',
        'Can you search the web and tell me about the most current idk surprise me'
    ])('routes natural web scrape/lookup request to chat web pipeline: %s', req => {
        expect(isDiscordWebLookupRequest(req)).toBe(true);
        expect(isDiscordExecutionRequest(req)).toBe(false);
    });
});
