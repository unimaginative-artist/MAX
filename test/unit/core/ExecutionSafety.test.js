import { canRunInlineTool } from '../../../core/ExecutionSafety.js';
import { requiresOperatorApproval } from '../../../core/CommandPolicyEngine.js';

test('chat may inspect facts but cannot bypass the execution approval lane', () => {
    expect(canRunInlineTool('file', 'read')).toBe(true);
    expect(canRunInlineTool('diagnostics', 'status')).toBe(true);
    expect(canRunInlineTool('file', 'write')).toBe(false);
    expect(canRunInlineTool('git', 'push')).toBe(false);
    expect(canRunInlineTool('goals', 'add')).toBe(false);
    expect(canRunInlineTool('shell', 'run')).toBe(false);
});

test('shell variants of git and delete operations still need operator approval', () => {
    expect(requiresOperatorApproval('git push origin main')).toBe(true);
    expect(requiresOperatorApproval('git -C repo commit -m update')).toBe(true);
    expect(requiresOperatorApproval('pwsh -Command "Remove-Item scratch/example.txt"')).toBe(true);
    expect(requiresOperatorApproval('npm run test:unit')).toBe(false);
    expect(requiresOperatorApproval('git status --short')).toBe(false);
});

test('canRunInlineTool rejects mutating browser navigation in inline chat', () => {
    expect(canRunInlineTool('mcp_playwright', 'browser_navigate')).toBe(false);
    expect(canRunInlineTool('mcp_playwright', 'browser_snapshot')).toBe(true);
    expect(canRunInlineTool('mcp_playwright', 'browser_tabs')).toBe(true);
});
