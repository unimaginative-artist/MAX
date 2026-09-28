import { isDiscordExecutionRequest, executionModeFor } from '../../../core/DiscordIntent.js';

describe('Discord execution routing', () => {
    test.each([
        'Build a neocortex prototype',
        'Can you just build it?',
        "I'd like for you to try and build the neocortex",
        'Can you analyze SOMA’s codebase and look for gaps?',
        'No questions, can you just build it?'
    ])('routes a request to do work: %s', request => {
        expect(isDiscordExecutionRequest(request)).toBe(true);
    });

    test.each([
        'How does the neocortex work?',
        'What tools do you have?',
        'Is it possible to build a neocortex?',
        'I am having SOMA run a trading backtest'
    ])('keeps a question or report in chat: %s', request => {
        expect(isDiscordExecutionRequest(request)).toBe(false);
    });

    test('classifies building as a modification and analysis as inspection', () => {
        expect(executionModeFor('Can you build it?')).toBe('modify');
        expect(executionModeFor('Analyze the codebase')).toBe('inspect');
    });
});
