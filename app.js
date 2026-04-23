const colors = ['#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#ef4444', '#3b82f6'];
let colorIndex = 0;

const engine = new Scheduler();
let pIdCounter = 1;

// UI Elements
const processListEl = document.getElementById('process-list');
const btnAdd = document.getElementById('add-process-btn');
const btnRun = document.getElementById('run-btn');
const btnReset = document.getElementById('reset-btn');

const inputAlgo = document.getElementById('algorithm');
const inputMlModel = document.getElementById('ml-model');
const inputAlpha = document.getElementById('alpha');
const displayAlpha = document.getElementById('alpha-val');

const ganttChart = document.getElementById('gantt-chart');
const timeAxis = document.getElementById('time-axis');
const valAvgWait = document.getElementById('avg-wait');
const valAvgTat = document.getElementById('avg-tat');
const valPredError = document.getElementById('pred-error');
const ganttScroll = document.getElementById('gantt-scroll');

const inputCycles = document.getElementById('cycles');
const inputTq = document.getElementById('time-quantum');
const tqControlGroup = document.getElementById('tq-control-group');
const statsTbody = document.getElementById('stats-tbody');

function getNextColor() {
    const c = colors[colorIndex % colors.length];
    colorIndex++;
    return c;
}

function renderProcessList() {
    processListEl.innerHTML = '';
    engine.processes.forEach(p => {
        const div = document.createElement('div');
        div.className = 'process-item';
        div.style.setProperty('--p-color', p.color);
        div.innerHTML = `
            <div class="process-item-details">
                <span class="p-id">Process ${p.id}</span>
                <span class="p-stat">Latest Predicted Burst: ${p.predictedBurst.toFixed(1)} ms</span>
            </div>
        `;
        processListEl.appendChild(div);
    });
}

function addProcess() {
    const id = `P${pIdCounter++}`;
    const p = new Process(id, getNextColor(), 10); // initial arbitrary guess of 10ms for all
    engine.addProcess(p);
    renderProcessList();
}

function updateAlphaDisplay() {
    displayAlpha.textContent = inputAlpha.value;
}

function runSimulation() {
    if (engine.processes.length === 0) {
        alert("Please add at least one process workload.");
        return;
    }
    const algo = inputAlgo.value;
    const model = inputMlModel.value;
    const alpha = parseFloat(inputAlpha.value);
    const cycles = parseInt(inputCycles.value, 10) || 8;
    const tq = parseInt(inputTq.value, 10) || 3;

    // Provide visual feedback for recalculating
    ganttChart.innerHTML = '';
    timeAxis.innerHTML = '';
    
    // Simulate scheduling these processes
    engine.run(algo, model, alpha, cycles, tq); 

    renderGantt();
    renderMetrics();
    renderProcessList(); // Updates list UI with the new predicted burst times
    renderStatsTable();
}

function renderGantt() {
    ganttChart.innerHTML = '';
    timeAxis.innerHTML = '';

    if (engine.executionLog.length === 0) return;

    const totalTime = engine.executionLog[engine.executionLog.length - 1].end;
    const pxPerUnit = 4; // Zoom scale 

    ganttChart.style.width = `${totalTime * pxPerUnit}px`;
    timeAxis.style.width = `${totalTime * pxPerUnit}px`;

    let prevEnd = 0;

    engine.executionLog.forEach(log => {
        // Did we have idle time before this log?
        if (log.start > prevEnd) {
            const idleWidth = (log.start - prevEnd) * pxPerUnit;
            const idleBar = document.createElement('div');
            idleBar.style.width = `${idleWidth}px`;
            idleBar.style.height = '100%';
            idleBar.style.display = 'inline-block';
            idleBar.style.background = 'repeating-linear-gradient(45deg, rgba(255,255,255,0.05), rgba(255,255,255,0.05) 5px, transparent 5px, transparent 10px)';
            ganttChart.appendChild(idleBar);
        }

        const bar = document.createElement('div');
        bar.className = 'gantt-bar';
        bar.style.backgroundColor = log.color;
        bar.style.width = `${log.duration * pxPerUnit}px`;
        bar.textContent = log.id;
        bar.setAttribute('data-tooltip', `${log.id} 
[${log.start} - ${log.end}] 
Act Burst: ${log.duration}ms 
Pred Burst: ${log.predicted.toFixed(1)}ms`);
        
        ganttChart.appendChild(bar);

        // Add tick marks at start
        const tick = document.createElement('div');
        tick.className = 'time-tick';
        tick.style.left = `${log.start * pxPerUnit}px`;
        tick.textContent = log.start;
        timeAxis.appendChild(tick);

        prevEnd = log.end;
    });

    const endTick = document.createElement('div');
    endTick.className = 'time-tick';
    endTick.style.left = `${totalTime * pxPerUnit}px`;
    endTick.textContent = totalTime;
    timeAxis.appendChild(endTick);

    // Scroll to start
    ganttScroll.scrollLeft = 0;
}

function renderMetrics() {
    const jobs = engine.metrics.jobsCount || 1;
    valAvgWait.textContent = (engine.metrics.totalWait / jobs).toFixed(2) + ' ms';
    valAvgTat.textContent = (engine.metrics.totalTurnaround / jobs).toFixed(2) + ' ms';
    valPredError.textContent = ((engine.metrics.totalErrorPercent / jobs) * 100).toFixed(2) + '%';

    // Animate numbers (simple scale bounce effect)
    document.querySelectorAll('.metric-value').forEach(el => {
        el.style.transform = 'scale(1.1)';
        el.style.color = 'white';
        setTimeout(() => {
            el.style.transform = 'scale(1)';
            el.style.color = '';
        }, 200);
    });
}

function renderStatsTable() {
    statsTbody.innerHTML = '';
    if (!engine.processStats) return;

    Object.values(engine.processStats).forEach(stat => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${stat.id}</strong></td>
            <td>${stat.avgPredicted.toFixed(2)} ms</td>
            <td>${stat.avgActual.toFixed(2)} ms</td>
            <td>${stat.avgWait.toFixed(2)} ms</td>
            <td>${stat.avgTat.toFixed(2)} ms</td>
        `;
        statsTbody.appendChild(tr);
    });
}

function resetSimulation() {
    engine.processes = [];
    pIdCounter = 1;
    colorIndex = 0;
    engine.resetMetrics();
    
    ganttChart.innerHTML = '';
    timeAxis.innerHTML = '';
    ganttChart.style.width = '100%';
    timeAxis.style.width = '100%';
    
    valAvgWait.textContent = '0.0 ms';
    valAvgTat.textContent = '0.0 ms';
    valPredError.textContent = '0.00%';
    
    statsTbody.innerHTML = '';
    
    renderProcessList();
}

// Event Listeners
btnAdd.addEventListener('click', addProcess);
btnRun.addEventListener('click', runSimulation);
btnReset.addEventListener('click', resetSimulation);
inputAlpha.addEventListener('input', updateAlphaDisplay);
inputMlModel.addEventListener('change', () => {
    const alphaControl = document.querySelector('.alpha-control');
    if (inputMlModel.value === 'sma') {
        alphaControl.style.opacity = '0.3';
        inputAlpha.disabled = true;
    } else {
        alphaControl.style.opacity = '1';
        inputAlpha.disabled = false;
    }
});
inputAlgo.addEventListener('change', () => {
    if (inputAlgo.value === 'rr') {
        tqControlGroup.style.display = 'block';
    } else {
        tqControlGroup.style.display = 'none';
    }
});

// Setup Initial state with 4 processes seamlessly
for(let i=0; i<4; i++) {
    addProcess();
}
