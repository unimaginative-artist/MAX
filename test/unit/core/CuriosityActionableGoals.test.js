import { buildActionableCuriosityGoal } from '../../../core/CuriosityEngine.js';

describe('CuriosityEngine — Actionable Verifiable Goal Generation', () => {
    test('proposes a build unit-test goal for uncovered codebase files', () => {
        const goal = buildActionableCuriosityGoal(
            { topic: 'Architecture of core/FooModule.js', targetType: 'codebase', targetQuery: 'core/FooModule.js' },
            'Found untested edge cases in core/FooModule.js',
            { testExistsFn: () => false }
        );
        expect(goal.type).toBe('build');
        expect(goal.title).toBe('Improve test coverage: Create unit test for core/FooModule.js');
        expect(goal.description).toContain('test/unit/core/FooModule.test.js');
    });

    test('proposes a soma:doctor health audit when SOMA/bridge/latency issues surface', () => {
        const goal = buildActionableCuriosityGoal(
            { topic: 'SOMA bridge latency spike', targetType: 'telemetry' },
            'Observed intermittent timeout talking to SOMA health endpoint',
            { testExistsFn: () => true }
        );
        expect(goal.title).toBe('Run soma:doctor health audit and log regressions');
        expect(goal.priority).toBe(0.65);
    });

    test('proposes an ArchitecturalScout benchmarked improvement for bottleneck insights', () => {
        const goal = buildActionableCuriosityGoal(
            { topic: 'Queue scheduler bottleneck', targetType: 'codebase', targetQuery: 'core/Covered.js' },
            'Identified a performance bottleneck and reliability weakness in queue scheduling',
            { testExistsFn: () => true }
        );
        expect(goal.title).toContain('Scout benchmarked improvement');
        expect(goal.description).toContain('LocalBenchmarkSuite');
    });
});
