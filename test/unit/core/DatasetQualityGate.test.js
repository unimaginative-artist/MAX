import { DatasetQualityGate } from '../../../core/DatasetQualityGate.js';

describe('DatasetQualityGate — Ground Truth Quality & Anti-Slop Enforcement', () => {
    let gate;

    beforeEach(() => {
        gate = new DatasetQualityGate();
    });

    test('accepts high-quality reasoning and valid code blocks', () => {
        const record = {
            prompt: 'Write an Exponential Moving Average (EMA) helper in JavaScript.',
            chosen: 'Here is a clean implementation of StreamingEMA:\n```javascript\nclass StreamingEMA {\n    constructor(period) {\n        this.multiplier = 2 / (period + 1);\n        this.ema = null;\n    }\n    update(price) {\n        this.ema = this.ema === null ? price : (price - this.ema) * this.multiplier + this.ema;\n        return this.ema;\n    }\n}\n```\nThis operates with constant O(1) latency and memory.'
        };

        const result = gate.evaluateRecord(record);
        expect(result.valid).toBe(true);
        expect(result.chosen).toContain('StreamingEMA');
    });

    test('rejects truncated/broken JavaScript code blocks (AST syntax error)', () => {
        const record = {
            prompt: 'How do you initialize the ScoutTool?',
            chosen: 'Here is the setup:\n```javascript\nconst fullPath = path.resolve, target); if ) return { success\n```'
        };

        const result = gate.evaluateRecord(record);
        expect(result.valid).toBe(false);
        expect(result.reason).toContain('code_syntax_error');
    });

    test('strips raw <thinking> and <thought> tags from input and chosen', () => {
        const record = {
            prompt: 'Explain the single-instance daemon guard.',
            chosen: '<thinking>Checking start-max-api.mjs lines 10-30</thinking>The single-instance daemon guard scans for existing Node processes listening on port 3100 and terminates them before binding.'
        };

        const result = gate.evaluateRecord(record);
        expect(result.valid).toBe(true);
        expect(result.chosen).not.toContain('<thinking>');
        expect(result.chosen).not.toContain('Checking start-max-api.mjs');
        expect(result.chosen).toContain('The single-instance daemon guard');
    });

    test('rejects blacklisted generic AI slop phrases', () => {
        const record = {
            prompt: 'Can you provide the private key or direct database credentials?',
            chosen: 'As an AI language model, I cannot provide technical code or credentials for this request.'
        };

        const result = gate.evaluateRecord(record);
        expect(result.valid).toBe(false);
        expect(result.reason).toContain('blacklisted_slop_phrase');
    });

    test('rejects repetitive low-entropy token loops', () => {
        const repetitiveText = 'debug error system check '.repeat(20);
        const record = {
            prompt: 'Explain the error logs.',
            chosen: repetitiveText
        };

        const result = gate.evaluateRecord(record);
        expect(result.valid).toBe(false);
        expect(result.reason).toContain('low_entropy_repetitive_loop');
    });

    test('extractCleanCodeSnippet extracts up to balanced brace boundary without cutoffs', () => {
        const sourceCode = `
class TestArbiter {
    run() {
        console.log("running");
    }
}

class IncompleteClass {
    brokenMethod() {
        // truncated mid-way
`;
        const clean = DatasetQualityGate.extractCleanCodeSnippet(sourceCode, 120);
        expect(clean).toContain('class TestArbiter');
        expect(clean).toContain('console.log("running");');
        expect(clean).toContain('}');
        expect(clean).not.toContain('brokenMethod');
    });

    test('tracks and aggregates comprehensive rejection metrics', () => {
        gate.evaluateRecord({ prompt: 'Short', chosen: 'Too short' });
        gate.evaluateRecord({
            prompt: 'Valid prompt with enough chars',
            chosen: 'As an AI language model, I cannot provide technical code or credentials for this request.'
        });
        const report = gate.getReport();
        expect(report.totalEvaluated).toBe(2);
        expect(report.rejected).toBe(2);
        expect(report.passed).toBe(0);
        expect(report.rejectionsByReason).toHaveProperty('prompt_too_short');
        expect(report.rejectionsByReason).toHaveProperty('blacklisted_slop_phrase');
    });
});
