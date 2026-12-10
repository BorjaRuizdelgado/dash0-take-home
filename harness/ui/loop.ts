export interface LoopDeps<S, R> {
    runOnce: (settings: S) => Promise<R>;
    /** Wait after each run. `result` is undefined when runOnce threw. Negative values count as 0. */
    delayMs: (settings: S, result: R | undefined) => number;
    now?: () => Date;
}

export interface LoopStatus<S, R> {
    running: boolean;
    /** Running, or finishing the run that was in flight when it was stopped; manual runs wait until false. */
    busy: boolean;
    /** The settings of the running loop, null once stopped. */
    settings: S | null;
    iterations: number;
    lastRun: { result: R; finishedAt: string } | null;
}

export interface LoopController<S, R> {
    start(settings: S): void;
    stop(): void;
    status(): LoopStatus<S, R>;
    isRunning(): boolean;
    /** Running, or still finishing the run that was in flight when it was stopped. */
    isBusy(): boolean;
    /** Resolves when the current loop task has fully ended (for tests and shutdown). */
    idle(): Promise<void>;
}

/** Repeats runOnce with a cancellable wait between runs. At most one loop runs at a time. */
class Loop<S, R> implements LoopController<S, R> {
    private running = false;
    // Bumped on every fresh start, so a run or loop from an earlier start cannot record or continue.
    private session = 0;
    private settings: S | null = null;
    private iterations = 0;
    private lastRun: LoopStatus<S, R>['lastRun'] = null;
    private task: Promise<void> = Promise.resolve();
    private cancelWait: (() => void) | null = null;
    private inRun = false;

    constructor(private readonly deps: LoopDeps<S, R>) {}

    start(next: S): void {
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

    status(): LoopStatus<S, R> {
        return {
            running: this.running,
            busy: this.isBusy(),
            settings: this.running && this.settings !== null ? structuredClone(this.settings) : null,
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
    private liveSettings(id: number): S | null {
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

    /** Runs once and returns its result, or undefined when runOnce threw (nothing is recorded then). */
    private async iterate(id: number, current: S): Promise<R | undefined> {
        this.inRun = true;
        try {
            const result = await this.deps.runOnce(current);
            if (id === this.session) {
                const now = this.deps.now ?? (() => new Date());
                this.lastRun = { result, finishedAt: now().toISOString() };
                this.iterations += 1;
            }
            return result;
        } catch {
            // A failed iteration records nothing; the loop keeps going.
            return undefined;
        } finally {
            this.inRun = false;
        }
    }

    private async runLoop(id: number): Promise<void> {
        let current = this.liveSettings(id);
        while (current !== null) {
            const result = await this.iterate(id, current);
            current = this.liveSettings(id);
            if (current !== null) {
                await this.wait(Math.max(0, this.deps.delayMs(current, result)));
                current = this.liveSettings(id);
            }
        }
    }
}

export function createLoop<S, R>(deps: LoopDeps<S, R>): LoopController<S, R> {
    return new Loop(deps);
}
