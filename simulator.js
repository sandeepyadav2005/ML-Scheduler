class MLPredictor {
    static expSmoothing(history, alpha, initialGuess) {
        if (history.length === 0) return initialGuess;
        let prediction = initialGuess;
        for (let actual of history) {
            prediction = alpha * actual + (1 - alpha) * prediction;
        }
        return prediction;
    }

    static simpleMovingAverage(history, windowSize = 3, initialGuess) {
        if (history.length === 0) return initialGuess;
        const recent = history.slice(-Math.min(windowSize, history.length));
        const sum = recent.reduce((a, b) => a + b, 0);
        return sum / recent.length;
    }
}

class Process {
    constructor(id, color, initialGuess = 10) {
        this.id = id;
        this.color = color;
        this.history = []; // Array of actual burst times from past executions
        
        // Randomize base internal burst behavior
        this.baseBurst = Math.floor(Math.random() * 20) + 5; 
        
        this.predictedBurst = initialGuess;
        this.arrivalOffset = 0; // Relative arrival offset
    }

    // A process generates a new burst time resembling its internal behavior (with some noise)
    generateNextBurst() {
        const noise = Math.floor(Math.random() * 7) - 3; // -3 to +3 logic variations
        let actual = this.baseBurst + noise;
        return actual > 0 ? actual : 1; 
    }

    updatePrediction(model, alpha) {
        if (model === 'exp-smooth') {
            this.predictedBurst = MLPredictor.expSmoothing(this.history, alpha, 10);
        } else if (model === 'sma') {
            this.predictedBurst = MLPredictor.simpleMovingAverage(this.history, 3, 10);
        }
        return this.predictedBurst;
    }
}

class Scheduler {
    constructor() {
        this.processes = []; // Persistent processes through cycles
        this.executionLog = []; // {pid, color, start, duration, end, predicted}
        this.metrics = {
            totalWait: 0,
            totalTurnaround: 0,
            totalErrorPercent: 0,
            jobsCount: 0
        };
    }

    addProcess(p) {
        this.processes.push(p);
    }

    resetMetrics() {
        this.executionLog = [];
        this.metrics = { totalWait: 0, totalTurnaround: 0, totalErrorPercent: 0, jobsCount: 0 };
        this.processStats = {};
    }

    run(algorithm, mlModel, alpha, numCycles = 8, tq = 3) {
        this.resetMetrics();
        let currentTime = 0;

        // Run multiple scheduling cycles
        for (let cycle = 0; cycle < numCycles; cycle++) {
            
            // Snapshot of "jobs" for the current cycle
            let readyQueue = this.processes.map((p, idx) => {
                const actual = p.generateNextBurst();
                // Randomize slightly the arrival order per cycle
                const arrivalTime = currentTime + Math.floor(Math.random() * 4 * idx); 
                return {
                    ref: p,
                    id: p.id,
                    color: p.color,
                    arrivalTime: arrivalTime,
                    actualBurst: actual,
                    remainingBurst: actual,
                    predictedBurst: p.predictedBurst,
                    waitingTime: 0,
                    turnaroundTime: 0,
                    firstStart: -1,
                    lastEnd: arrivalTime,
                    isCompleted: false
                };
            });

            readyQueue.sort((a, b) => a.arrivalTime - b.arrivalTime); // By arrival originally
            
            let completed = 0;
            let n = readyQueue.length;
            
            // For Round Robin
            let rrQueue = []; // indices of readyQueue
            let lastCurrentTime = currentTime;

            while (completed < n) {
                // Find available jobs in the queue
                let available = [];
                for (let i = 0; i < n; i++) {
                    if (!readyQueue[i].isCompleted && readyQueue[i].arrivalTime <= currentTime) {
                        available.push(i);
                    }
                }

                if (available.length === 0) {
                    let nextArrival = Infinity;
                    for (let i = 0; i < n; i++) {
                         if (!readyQueue[i].isCompleted && readyQueue[i].arrivalTime > currentTime) {
                             nextArrival = Math.min(nextArrival, readyQueue[i].arrivalTime);
                         }
                    }
                    if (nextArrival !== Infinity) {
                         currentTime = nextArrival;
                         lastCurrentTime = currentTime;
                    } else {
                         currentTime++;
                    }
                    continue;
                }

                // Algorithm Core Selection Logic
                let selectedIndex = 0;
                let runDuration = 0;
                
                if (algorithm === 'rr') {
                    // Update rrQueue with newly arrived jobs
                    for (let i = 0; i < n; i++) {
                        if (!readyQueue[i].isCompleted && readyQueue[i].arrivalTime <= currentTime && readyQueue[i].arrivalTime > lastCurrentTime) {
                            if (!rrQueue.includes(i)) rrQueue.push(i);
                        }
                    }
                    // Initial load if empty but jobs available
                    if (rrQueue.length === 0) {
                        for(let idx of available) {
                            if(!rrQueue.includes(idx)) rrQueue.push(idx);
                        }
                    }
                    
                    if (rrQueue.length === 0) { currentTime++; continue; }
                    
                    selectedIndex = rrQueue.shift();
                    let job = readyQueue[selectedIndex];
                    runDuration = Math.min(job.remainingBurst, tq);

                } else if (algorithm === 'srtf') {
                    // Preemptive SJF based on remaining burst
                    available.sort((a, b) => {
                        let jA = readyQueue[a], jB = readyQueue[b];
                        if (jA.remainingBurst === jB.remainingBurst) return jA.arrivalTime - jB.arrivalTime;
                        return jA.remainingBurst - jB.remainingBurst;
                    });
                    selectedIndex = available[0];
                    let job = readyQueue[selectedIndex];
                    
                    // Run until completion OR next arrival
                    let nextArrival = Infinity;
                    for (let i = 0; i < n; i++) {
                         if (!readyQueue[i].isCompleted && readyQueue[i].arrivalTime > currentTime) {
                             nextArrival = Math.min(nextArrival, readyQueue[i].arrivalTime);
                         }
                    }
                    
                    runDuration = job.remainingBurst;
                    if (currentTime + runDuration > nextArrival) {
                        runDuration = nextArrival - currentTime;
                    }

                } else {
                    // Non-preemptive
                    available.sort((a, b) => {
                        let jA = readyQueue[a], jB = readyQueue[b];
                        if (algorithm === 'isl') {
                            if (jA.predictedBurst === jB.predictedBurst) return jA.arrivalTime - jB.arrivalTime;
                            return jA.predictedBurst - jB.predictedBurst;
                        } else if (algorithm === 'sjf-actual') {
                            if (jA.actualBurst === jB.actualBurst) return jA.arrivalTime - jB.arrivalTime;
                            return jA.actualBurst - jB.actualBurst;
                        } else {
                            return jA.arrivalTime - jB.arrivalTime;
                        }
                    });
                    selectedIndex = available[0];
                    runDuration = readyQueue[selectedIndex].remainingBurst;
                }

                let job = readyQueue[selectedIndex];
                
                if (job.firstStart === -1) {
                    job.firstStart = currentTime;
                }
                
                // Add to wait time the time it waited since its last active period
                job.waitingTime += (currentTime - job.lastEnd);
                lastCurrentTime = currentTime;

                this.executionLog.push({
                    id: job.id,
                    color: job.color,
                    start: currentTime,
                    duration: runDuration,
                    end: currentTime + runDuration,
                    predicted: job.predictedBurst
                });

                currentTime += runDuration;
                job.remainingBurst -= runDuration;
                job.lastEnd = currentTime;
                
                if (job.remainingBurst <= 0) {
                    job.isCompleted = true;
                    job.turnaroundTime = currentTime - job.arrivalTime;
                    completed++;
                    
                    let error = Math.abs(job.predictedBurst - job.actualBurst) / job.actualBurst;
                    this.metrics.totalErrorPercent += error;
                    this.metrics.totalWait += job.waitingTime;
                    this.metrics.totalTurnaround += job.turnaroundTime;
                    this.metrics.jobsCount++;
                    
                    // Learn from this actual burst
                    job.ref.history.push(job.actualBurst);
                    job.ref.updatePrediction(mlModel, alpha);

                    // Record process stats
                    if (!this.processStats[job.id]) {
                        this.processStats[job.id] = { id: job.id, wait: 0, tat: 0, actual: 0, pred: 0, count: 0 };
                    }
                    this.processStats[job.id].wait += job.waitingTime;
                    this.processStats[job.id].tat += job.turnaroundTime;
                    this.processStats[job.id].actual += job.actualBurst;
                    this.processStats[job.id].pred += job.predictedBurst;
                    this.processStats[job.id].count++;
                } else {
                    if (algorithm === 'rr') {
                        // Re-add to RR queue. Add any new arrivals during runDuration first.
                        for (let i = 0; i < n; i++) {
                            if (!readyQueue[i].isCompleted && readyQueue[i].arrivalTime <= currentTime && readyQueue[i].arrivalTime > lastCurrentTime) {
                                if (!rrQueue.includes(i) && i !== selectedIndex) rrQueue.push(i);
                            }
                        }
                        rrQueue.push(selectedIndex);
                    }
                }
            }
        }

        // Finalize process stats averages
        for (let id in this.processStats) {
            let s = this.processStats[id];
            s.avgWait = s.wait / s.count;
            s.avgTat = s.tat / s.count;
            s.avgActual = s.actual / s.count;
            s.avgPredicted = s.pred / s.count;
        }
    }
}
