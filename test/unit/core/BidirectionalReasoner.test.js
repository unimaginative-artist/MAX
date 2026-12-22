import { BidirectionalReasoner } from '../../../core/BidirectionalReasoner.js';

describe('BidirectionalReasoner — Zero-LLM Forward, Backward & Meet-in-the-Middle Reasoning', () => {
    test('forward chaining proves safe_to_commit when all prerequisites hold without an LLM', () => {
        const reasoner = new BidirectionalReasoner();
        const res = reasoner.reasonBidirectional('patch_verified', [
            'syntax_checked',
            'tests_passed',
            'benchmark_passed'
        ]);

        expect(res.usedLlm).toBe(false);
        expect(res.proven).toBe(true);
        expect(res.derivedFacts).toContain('patch_verified');
        expect(res.missingFacts).toEqual([]);
        expect(res.actionPlan).toEqual([]);
        expect(res.contradictions).toEqual([]);
    });

    test('bidirectional meet-in-the-middle prunes satisfied subgoals and produces exact minimal action plan', () => {
        const reasoner = new BidirectionalReasoner();
        // We already have target_file_exists, syntax_checked, diff_within_bounds, and no_secrets_in_diff.
        // Backward search should prune syntax_checked & diff_within_bounds and ONLY plan jest -> benchmark -> commit!
        const res = reasoner.reasonBidirectional('safe_to_commit', [
            'target_file_exists',
            'syntax_checked',
            'diff_within_bounds',
            'no_secrets_in_diff'
        ]);

        expect(res.usedLlm).toBe(false);
        expect(res.proven).toBe(false);
        expect(res.missingFacts).toEqual([]);
        const actions = res.actionPlan.map(a => `${a.tool}:${a.action}`);
        expect(actions).toEqual(['shell:jest', 'benchmark:run_local', 'git:commit']);
        // Must NOT re-run node_check or diff_stat because forward facts already satisfied them!
        expect(actions).not.toContain('shell:node_check');
        expect(actions).not.toContain('git:diff_stat');
    });

    test('identifies exact missing leaf blockers for foreman_ready', () => {
        const reasoner = new BidirectionalReasoner();
        const res = reasoner.reasonBidirectional('foreman_ready', [
            'foreman_tests_green'
        ]);

        expect(res.proven).toBe(false);
        expect(res.missingFacts).toEqual([
            'event_loop_lag_fixed',
            'firewall_window_approved',
            'operational_keys_provisioned'
        ]);
    });

    test('detects logical contradictions and refuses to mark goal proven', () => {
        const reasoner = new BidirectionalReasoner();
        const res = reasoner.reasonBidirectional('soma_healthy', [
            'soma_http_200',
            'not:soma_http_200',
            'soma_auth_valid',
            'soma_no_critical_goal_failures'
        ]);

        expect(res.contradictions).toHaveLength(1);
        expect(res.contradictions[0].summary).toMatch(/contradiction/i);
        expect(res.proven).toBe(false);
    });

    test('handles cyclic rules safely without infinite recursion', () => {
        const reasoner = new BidirectionalReasoner({
            rules: [
                { id: 'r1', conclusion: 'a', premises: ['b'] },
                { id: 'r2', conclusion: 'b', premises: ['a'] }
            ]
        });

        const res = reasoner.reasonBidirectional('a', []);
        expect(res.usedLlm).toBe(false);
        expect(res.proven).toBe(false);
        expect(res.missingFacts).toContain('a');
    });

    test('abductive diagnosis ranks root causes, eliminates ruled-out causes, and picks next probe', () => {
        const reasoner = new BidirectionalReasoner();
        // Both soma_offline and event_loop_stall explain health_probe_timeout,
        // but soma_http_200 rules out soma_offline -> event_loop_stall must win!
        const diag = reasoner.abduce(
            ['health_probe_timeout', 'http_503_recovery_hold'],
            ['soma_http_200']
        );

        expect(diag.usedLlm).toBe(false);
        expect(diag.topCause?.cause).toBe('event_loop_stall');
        expect(diag.ruledOut.map(r => r.cause)).toContain('soma_offline');
        expect(diag.nextProbe?.action).toBe('status');
    });

    test('counterfactual simulation predicts goal breakage when a key dependency drops', () => {
        const reasoner = new BidirectionalReasoner();
        const baseFacts = ['soma_http_200', 'soma_auth_valid', 'soma_no_critical_goal_failures'];

        // What if SOMA goes offline?
        const cf = reasoner.simulateCounterfactual('soma_healthy', baseFacts, {
            remove: ['soma_http_200'],
            add: ['not:soma_http_200', 'lan_reachable']
        });

        expect(cf.usedLlm).toBe(false);
        expect(cf.baselineProven).toBe(true);
        expect(cf.counterfactualProven).toBe(false);
        expect(cf.impact).toBe('breaks_goal');
        expect(cf.counterfactualActionPlan.map(a => `${a.tool}:${a.action}`)).toContain('soma:doctor');
    });

    test('reasonOmnidirectional runs all 4 directions in one zero-LLM pass', () => {
        const reasoner = new BidirectionalReasoner();
        const omni = reasoner.reasonOmnidirectional({
            goal: 'safe_to_commit',
            facts: ['target_file_exists', 'syntax_checked', 'tests_passed', 'benchmark_passed', 'diff_within_bounds', 'no_secrets_in_diff'],
            symptoms: ['inference_timeout', 'ollama_stopping_stuck'],
            counterfactual: { remove: ['tests_passed'] }
        });

        expect(omni.usedLlm).toBe(false);
        expect(omni.bidirectional.actionPlan.map(a => a.action)).toEqual(['commit']);
        expect(omni.diagnosis.topCause?.cause).toBe('ollama_runner_wedged');
        expect(omni.whatIf.counterfactualActionPlan.map(a => a.action)).toContain('jest');
    });
});
