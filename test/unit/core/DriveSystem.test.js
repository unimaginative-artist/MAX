import { DriveSystem } from '../../../core/DriveSystem.js';

describe('DriveSystem', () => {
    test('builds tension on idle ticks, decays on work/completion, and lowers action threshold under urgency', () => {
        const drive = new DriveSystem({
            tensionBuildRate: 0.25,
            tensionDecayOnWork: 0.15,
            tensionDecayOnComplete: 0.5,
            baseActionThreshold: 0.30,
            minActionThreshold: 0.05
        });

        expect(drive.tension).toBe(0);
        expect(drive.isUrgent()).toBe(false);
        expect(drive.getActionThreshold()).toBeCloseTo(0.30, 5);

        drive.onIdleTick();
        drive.onIdleTick();
        drive.onIdleTick();
        expect(drive.tension).toBeCloseTo(0.75, 5);
        expect(drive.isUrgent()).toBe(true);
        expect(drive.getActionThreshold()).toBeLessThan(0.15);
        expect(drive.confidenceMet(0.20)).toBe(true);

        drive.onTaskExecuted();
        expect(drive.tasksWorked).toBe(1);
        expect(drive.tension).toBeCloseTo(0.60, 5);

        drive.onGoalComplete('verify shield');
        expect(drive.goalsCompleted).toBe(1);
        expect(drive.tension).toBeCloseTo(0.10, 5);
        expect(drive.satisfaction).toBeGreaterThan(0.5);

        const oldGoal = { createdAt: Date.now() - 10 * 60 * 1000 };
        expect(drive.getUrgencyBoost(oldGoal)).toBeGreaterThanOrEqual(20);

        const status = drive.getStatus();
        expect(status.goalsCompleted).toBe(1);
        expect(status.tasksWorked).toBe(1);
        expect(typeof status.actionThreshold).toBe('number');
    });
});
