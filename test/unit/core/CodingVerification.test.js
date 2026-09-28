import { codingVerification, commandSucceeded, receiptInput, toolFeedback } from '../../../core/CodingVerification.js';

const write = (filePath = 'src/example.js') => ({ tool: 'file', action: 'write', success: true, ...receiptInput('file', 'write', { filePath, content: 'export const value = 2;\n' }) });
const read = (filePath = 'src/example.js', content = 'export const value = 2;\n') => ({ tool: 'file', action: 'read', success: true, params: { filePath }, result: { content, truncated: false } });
const check = (code = 0) => ({ tool: 'shell', action: 'run', success: true, params: { command: 'node --check src/example.js' }, result: { success: true, code } });

test('writing code is not verification', () => {
    expect(codingVerification([write()]).reason).toBe('missing_readback');
    expect(codingVerification([write(), read()]).reason).toBe('missing_post_edit_check');
});
test('read-back plus a successful post-edit command satisfies structural checks', () => {
    const result = codingVerification([write(), read(), check()]);
    expect(result.passed).toBe(true);
    expect(result.checks).toEqual(['node --check src/example.js']);
});
test('mismatched, partial or truncated reads cannot verify a write', () => {
    expect(codingVerification([write(), read(undefined, 'different'), check()]).reason).toBe('readback_mismatch');
    const partial = read(); partial.result.truncated = true;
    expect(codingVerification([write(), partial, check()]).passed).toBe(false);
});
test('tests run before an edit or with a non-zero exit do not verify it', () => {
    expect(codingVerification([check(), write(), read()]).passed).toBe(false);
    expect(codingVerification([write(), read(), check(1)]).passed).toBe(false);
    expect(commandSucceeded({ success: true, code: 1 })).toBe(false);
    expect(commandSucceeded({ success: true })).toBe(false);
});
test('data files need read-back but not code tests', () => {
    expect(codingVerification([write('scratch/data.txt'), read('scratch/data.txt')]).passed).toBe(true);
});
test('echoed test names and masking shell chains are not validation', () => {
    const echo = check(); echo.params.command = 'echo npm test';
    const chain = check(); chain.params.command = 'npm test; echo passed';
    expect(codingVerification([write(), read(), echo]).passed).toBe(false);
    expect(codingVerification([write(), read(), chain]).passed).toBe(false);
});
test('large tool feedback stays valid JSON and explicitly flags omitted content', () => {
    const result = { tool: 'file', action: 'read', success: true, result: { content: 'x'.repeat(50_000) } };
    const feedback = JSON.parse(toolFeedback(result));
    expect(feedback.result.contentTruncatedForContext).toBe(true);
    expect(feedback.result.content.length).toBe(16_000);
    expect(result.result.content.length).toBe(50_000);
});
