import type { ScenarioResult, Summary } from '../run';

export interface LoopSettings {
    baseUrl: string;
    apiKey?: string;
    intervalMs: number;
}

export interface RunReport {
    results: ScenarioResult[];
    summary: Summary;
    durationMs: number;
}

export interface LoopStatus {
    running: boolean;
    /** Running, or finishing the run that was in flight when it was stopped; manual runs wait until false. */
    busy: boolean;
    baseUrl: string | null;
    intervalMs: number | null;
    iterations: number;
    lastRun: (RunReport & { finishedAt: string }) | null;
}

export interface LoopDeps {
    runOnce: (settings: LoopSettings) => Promise<RunReport>;
    now?: () => Date;
}

export interface LoopController {
    start(settings: LoopSettings): void;
    stop(): void;
    status(): LoopStatus;
    isRunning(): boolean;
    /** Running, or still finishing the run that was in flight when it was stopped. */
    isBusy(): boolean;
    /** Resolves when the current loop task has fully ended (for tests and shutdown). */
    idle(): Promise<void>;
}

/** Repeats runOnce with a cancellable wait between runs. At most one loop runs at a time. */
class Loop implements LoopController {
    private running = false;
    // Bumped on every fresh start, so a run or loop from an earlier start cannot record or continue.
    private session = 0;
    private settings: LoopSettings | null = null;
    private iterations = 0;
    private lastRun: LoopStatus['lastRun'] = null;
    private task: Promise<void> = Promise.resolve();
    private cancelWait: (() => void) | null = null;
    private inRun = false;

    constructor(private readonly deps: LoopDeps) {}

    start(next: LoopSettings): void {
        this.settings = next;
        if (this.running) {
            return;
        }
        this.running = true;
        this.session += 1;
        this.iterations = 0;
        this.lastRun = null;
        const id = this.session;
        // Chained behind the previous loop so an in-flight run never overlaps the next one.
        this.task = this.task.then(() => this.runLoop(id));
    }

    stop(): void {
        this.running = false;
        this.cancelWait?.();
    }

    status(): LoopStatus {
        const active = this.running ? this.settings : null;
        return {
            running: this.running,
            busy: this.isBusy(),
            baseUrl: active?.baseUrl ?? null,
            intervalMs: active?.intervalMs ?? null,
            iterations: this.iterations,
            lastRun: this.lastRun === null ? null : structuredClone(this.lastRun),
        };
    }

    isRunning(): boolean {
        return this.running;
    }

    isBusy(): boolean {
        return this.running || this.inRun;
    }

    idle(): Promise<void> {
        return this.task;
    }

    /** The settings for session `id` while it is still the running loop, otherwise null. */
    private liveSettings(id: number): LoopSettings | null {
        return this.running && id === this.session ? this.settings : null;
    }

    private wait(ms: number): Promise<void> {
        return new Promise((resolve) => {
            const done = (): void => {
                clearTimeout(timer);
                this.cancelWait = null;
                resolve();
            };
            const timer = setTimeout(done, ms);
            this.cancelWait = done;
        });
    }

    private async iterate(id: number, current: LoopSettings): Promise<void> {
        this.inRun = true;
        try {
            const report = await this.deps.runOnce(current);
            if (id === this.session) {
                const now = this.deps.now ?? (() => new Date());
                this.lastRun = { ...report, finishedAt: now().toISOString() };
                this.iterations += 1;
            }
        } catch {
            // A failed iteration records nothing; the loop keeps going.
        } finally {
            this.inRun = false;
        }
    }

    private async runLoop(id: number): Promise<void> {
        let current = this.liveSettings(id);
        while (current) {
            await this.iterate(id, current);
            current = this.liveSettings(id);
            if (current) {
                await this.wait(current.intervalMs);
                current = this.liveSettings(id);
            }
        }
    }
}

export function createLoop(deps: LoopDeps): LoopController {
    return new Loop(deps);
}
