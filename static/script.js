const { invoke } = window.__TAURI__.core;
const { open } = window.__TAURI__.dialog;
const { writeFile, stat } = window.__TAURI__.fs;

document.addEventListener('DOMContentLoaded', () => {
    // Elements
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input'); // Keep for now, but hidden
    const processBtn = document.getElementById('process-btn');
    const recordBtn = document.getElementById('record-btn');
    const recordStatus = document.getElementById('record-status');
    const timerDisplay = document.getElementById('recording-timer');
    const visualizer = document.getElementById('visualizer');
    const resultsPanel = document.getElementById('results-panel');
    const resultContent = document.getElementById('result-text');
    const processingOverlay = document.getElementById('processing-overlay');
    const copyBtn = document.getElementById('copy-btn');
    const downloadBtn = document.getElementById('download-btn');
    const modelSelect = document.getElementById('model-select');
    const languageInput = document.getElementById('language-input');
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    // State
    let currentFilePath = null;
    let mediaRecorder = null;
    let audioChunks = [];
    let recordingStartTime = null;
    let timerInterval = null;
    let selectedMode = 'upload'; // upload or record

    // Dependency Check logic
    // Dependency Check logic - REMOVED for standalone
    async function checkDependencies() {
        // No-op
        console.log("Standalone mode: skipping dependency checks");
    }



    // Run check on load
    checkDependencies();

    // Tabs
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            const tabId = btn.dataset.tab;
            document.getElementById(`${tabId}-tab`).classList.add('active');
            selectedMode = tabId;
            updateProcessBtnState();
        });
    });

    // File Upload Logic
    dropZone.addEventListener('click', async () => {
        try {
            const selected = await open({
                multiple: false,
                filters: [{
                    name: 'Audio/Video',
                    extensions: ['mp3', 'wav', 'mp4', 'm4a', 'ogg', 'flac', 'mov', 'mk4']
                }]
            });
            if (selected) {
                // If multiple=false, selected is a string (path) or null
                handleFile(selected);
            }
        } catch (err) {
            console.error("Failed to open dialog:", err);
            // Fallback to old input if dialog fails (unlikely in Tauri)
            fileInput.click();
        }
    });

    // Drag & Drop
    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        if (e.dataTransfer.files.length) {
            // In Tauri webview, File object might have a path property
            const file = e.dataTransfer.files[0];
            // @ts-ignore
            if (file.path) {
                // @ts-ignore
                handleFile(file.path, file.name, file.size);
            } else {
                // Fallback: This usually happens in browser mode, not Tauri app.
                // We can try to rely on 'name' but path is needed for backend.
                if (window.__TAURI__) {
                    alert("Could not detect file path. Please use the Click to Upload method.");
                } else {
                    alert("Not running in Tauri context.");
                }
            }
        }
    });

    async function handleFile(pathOrFile, nameOverride = null, sizeOverride = null) {
        let path = pathOrFile;
        let name = nameOverride;
        let size = sizeOverride;

        if (!name || !size) {
            try {
                // Use backend command to avoid permission issues with arbitrary paths
                const info = await invoke('get_file_info', { path: path });
                size = info.size;
                name = info.name; // Use backend name if available
            } catch (e) {
                console.error("Failed to get file info:", e);
                name = path.split(/[\\/]/).pop() || "Unknown File";
                size = 0;
            }
        }

        currentFilePath = path;

        const dropContent = dropZone.querySelector('.drop-content');
        dropContent.innerHTML = `
            <i class="fa-solid fa-check-circle" style="color: var(--success-color)"></i>
            <p>${name}</p>
            <span>${formatBytes(size)}</span>
        `;
        updateProcessBtnState();
    }

    // Recording Logic
    // Create visualizer bars
    for (let i = 0; i < 20; i++) {
        const bar = document.createElement('div');
        bar.classList.add('bar');
        bar.style.height = '4px';
        visualizer.appendChild(bar);
    }

    recordBtn.addEventListener('click', async () => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
            stopRecording();
        } else {
            startRecording();
        }
    });

    async function startRecording() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaRecorder = new MediaRecorder(stream);
            audioChunks = [];

            mediaRecorder.ondataavailable = (e) => audioChunks.push(e.data);
            mediaRecorder.onstop = async () => {
                const blob = new Blob(audioChunks, { type: 'audio/wav' });

                // Save to temp file
                const buffer = await blob.arrayBuffer();
                const uint8 = new Uint8Array(buffer);
                const timestamp = Date.now();
                const filename = `/tmp/recording_${timestamp}.wav`;

                try {
                    await writeFile(filename, uint8);
                    handleFile(filename, `recording_${timestamp}.wav`, blob.size);

                    clearInterval(timerInterval);
                    recordBtn.classList.remove('recording');
                    recordBtn.innerHTML = '<i class="fa-solid fa-microphone"></i>';
                    recordStatus.textContent = 'Recording finished. Ready to process.';
                    visualizerAnimation(false);
                } catch (err) {
                    console.error("Failed to save recording:", err);
                    recordStatus.textContent = 'Error saving recording.';
                }
            };

            mediaRecorder.start();
            recordingStartTime = Date.now();
            timerInterval = setInterval(updateTimer, 1000);

            recordBtn.classList.add('recording');
            recordBtn.innerHTML = '<i class="fa-solid fa-stop"></i>';
            recordStatus.textContent = 'Recording...';
            visualizerAnimation(true);

        } catch (err) {
            console.error(err);
            alert('Could not access microphone.');
        }
    }

    function stopRecording() {
        mediaRecorder.stop();
        mediaRecorder.stream.getTracks().forEach(track => track.stop());
    }

    function updateTimer() {
        const diff = Math.floor((Date.now() - recordingStartTime) / 1000);
        const mins = Math.floor(diff / 60).toString().padStart(2, '0');
        const secs = (diff % 60).toString().padStart(2, '0');
        timerDisplay.textContent = `${mins}:${secs}`;
    }

    let visualizerInterval;
    function visualizerAnimation(active) {
        if (active) {
            const bars = document.querySelectorAll('.bar');
            visualizerInterval = setInterval(() => {
                bars.forEach(bar => {
                    const h = Math.random() * 40 + 4;
                    bar.style.height = `${h}px`;
                });
            }, 100);
        } else {
            clearInterval(visualizerInterval);
            document.querySelectorAll('.bar').forEach(b => b.style.height = '4px');
        }
    }

    function updateProcessBtnState() {
        if (selectedMode === 'upload' && currentFilePath) {
            processBtn.disabled = false;
        } else if (selectedMode === 'record' && currentFilePath) {
            processBtn.disabled = false;
        } else {
            processBtn.disabled = true;
        }
    }

    // Advanced Toggle
    const advancedToggle = document.getElementById('advanced-toggle');
    const advancedIcon = advancedToggle.querySelector('.fa-chevron-down');
    const advancedSettings = document.getElementById('advanced-settings');

    advancedToggle.addEventListener('click', () => {
        advancedSettings.classList.toggle('hidden');
        if (advancedSettings.classList.contains('hidden')) {
            advancedIcon.classList.remove('fa-chevron-up');
            advancedIcon.classList.add('fa-chevron-down');
        } else {
            advancedIcon.classList.remove('fa-chevron-down');
            advancedIcon.classList.add('fa-chevron-up');
        }
    });

    // Listen for events
    let unlisten = null;

    // API Call
    processBtn.addEventListener('click', async () => {
        if (!currentFilePath) return;

        resultsPanel.classList.remove('hidden');
        processingOverlay.classList.remove('hidden');
        resultContent.textContent = '';

        const processingLog = document.getElementById('processing-log');
        processingLog.innerHTML = ''; // Clear log
        processingLog.textContent = 'Initializing...';

        resultsPanel.scrollIntoView({ behavior: 'smooth' });

        const modelSize = modelSelect.value;
        const task = document.querySelector('input[name="task"]:checked').value;
        const language = languageInput.value.trim() || null;

        // Collect Advanced Options
        const advancedOptions = {
            beam_size: parseOptInt('beam-size'),
            best_of: parseOptInt('best-of'),
            temperature: parseOptFloat('temperature'),
            initial_prompt: getVal('initial-prompt'),
            word_timestamps: getChecked('word-timestamps'),
            fp16: getChecked('fp16'),
            condition_on_previous_text: getChecked('condition-prev'),
            logprob_threshold: parseOptFloat('logprob-threshold'),
            no_speech_threshold: parseOptFloat('no-speech-threshold'),
            output_format: document.getElementById('output-format').value
        };

        // Helper to get raw value or null
        function getVal(id) {
            const val = document.getElementById(id).value.trim();
            return val === '' ? null : val;
        }

        function parseOptInt(id) {
            const val = document.getElementById(id).value.trim();
            return val ? parseInt(val) : null;
        }

        function parseOptFloat(id) {
            const val = document.getElementById(id).value.trim();
            return val ? parseFloat(val) : null;
        }

        function getChecked(id) {
            return document.getElementById(id).checked;
        }

        // Setup real-time listener
        if (unlisten) unlisten();
        unlisten = await window.__TAURI__.event.listen('transcription_output', (event) => {
            const line = event.payload;

            // Append to log area (raw)
            const p = document.createElement('div');
            p.textContent = line;
            processingLog.appendChild(p);
            processingLog.scrollTop = processingLog.scrollHeight;

            // Attempt to parse Whisper timestamped output for main pane
            // Format: [00:00.000 --> 00:05.000]  some text
            const match = line.match(/\[\d{2}:\d{2}\.\d{3}\s+-->\s+\d{2}:\d{2}\.\d{3}\]\s+(.*)/);
            if (match && match[1]) {
                const textSegment = match[1].trim();
                // Append with space
                resultContent.textContent += (resultContent.textContent ? ' ' : '') + textSegment;
                resultsPanel.scrollTop = resultsPanel.scrollHeight;
            }
        });

        // Setup Stop Button
        const stopBtn = document.getElementById('stop-btn');
        stopBtn.onclick = async () => {
            stopBtn.disabled = true;
            processingLog.innerHTML += '<div style="color: red">Stopping...</div>';
            try {
                await invoke('stop_transcription');
            } catch (e) {
                console.error("Failed to stop:", e);
            }
        };
        stopBtn.disabled = false;

        try {
            console.log("Invoking transcribe...", { file_path: currentFilePath, model_size: modelSize, advanced: advancedOptions });
            const result = await invoke('transcribe', {
                filePath: currentFilePath,
                modelSize: modelSize,
                task: task,
                language: language,
                advancedOptions: advancedOptions
            });

            console.log("Transcription result:", result);

            if (result && result.text) {
                resultContent.textContent = result.text;
                document.getElementById('status-text').textContent = 'Completed';
                document.getElementById('status-dot').style.backgroundColor = 'var(--success-color)';
            } else {
                resultContent.textContent = "No text returned.";
            }

        } catch (error) {
            console.error(error);
            const errorMsg = error.toString();
            if (errorMsg.includes("Process terminated unexpectedly") || errorMsg.includes("Transcription stopped")) {
                // Append status, usually it means user stopped it.
                // Don't overwrite what we have so far!
                document.getElementById('status-text').textContent = 'Stopped';
                document.getElementById('status-dot').style.backgroundColor = 'var(--text-secondary)';
            } else {
                resultContent.textContent = `Error: ${error}`;
                document.getElementById('status-text').textContent = 'Error';
                document.getElementById('status-dot').style.backgroundColor = 'var(--danger-color)';
            }
        } finally {
            processingOverlay.classList.add('hidden');
            if (unlisten) {
                unlisten();
                unlisten = null;
            }
        }
    });

    // Copy & Download
    copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(resultContent.textContent);
        const icon = copyBtn.querySelector('i');
        icon.classList.remove('fa-copy');
        icon.classList.add('fa-check');
        setTimeout(() => {
            icon.classList.remove('fa-check');
            icon.classList.add('fa-copy');
        }, 2000);
    });

    downloadBtn.addEventListener('click', () => {
        const blob = new Blob([resultContent.textContent], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'transcription.txt';
        a.click();
        URL.revokeObjectURL(url);
    });

    // Utils
    function formatBytes(bytes, decimals = 2) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }

    // Models Logic
    const modelList = document.getElementById('model-list');
    const refreshModelsBtn = document.getElementById('refresh-models');

    tabBtns.forEach(btn => {
        if (btn.dataset.tab === 'models') {
            btn.addEventListener('click', loadModels);
        }
    });

    refreshModelsBtn.addEventListener('click', loadModels);

    async function loadModels() {
        modelList.innerHTML = '<div class="spinner" style="margin: 2rem auto;"></div>';
        try {
            const models = await invoke('get_model_list');
            renderModels(models);
        } catch (err) {
            modelList.innerHTML = `<p style="color: var(--danger-color); text-align: center;">Failed to load models: ${err}</p>`;
        }
    }

    function renderModels(models) {
        modelList.innerHTML = '';
        models.forEach(model => {
            const item = document.createElement('div');
            item.className = 'model-item';

            let statusHtml = '';
            let actionHtml = '';

            if (model.installed) {
                statusHtml = `<div class="model-status-tag"><i class="fa-solid fa-check"></i> Installed (${formatBytes(model.size)})</div>`;
                // Use window function to avoid scope issues in generated HTML click handler
                actionHtml = `<button class="btn-delete" onclick="window.deleteModel('${model.name}')"><i class="fa-solid fa-trash"></i></button>`;
            } else {
                actionHtml = `<button class="btn-download" onclick="window.downloadModel('${model.name}')"><i class="fa-solid fa-download"></i> Download</button>`;
            }

            item.innerHTML = `
                <div class="model-info">
                    <h4>${model.name}</h4>
                    <span>Official OpenAI Model</span>
                </div>
                <div class="model-actions">
                    ${statusHtml}
                    ${actionHtml}
                </div>
            `;
            modelList.appendChild(item);
        });
    }

    window.downloadModel = async (name) => {
        if (!confirm(`Download model '${name}'? This might take a while.`)) return;

        const overlay = document.getElementById('install-overlay');
        const text = document.getElementById('install-text');
        overlay.classList.remove('hidden');
        text.textContent = `Downloading ${name}...`;

        try {
            await invoke('download_model', { name: name });
            loadModels();
        } catch (err) {
            alert(`Download failed: ${err}`);
        } finally {
            overlay.classList.add('hidden');
        }
    };

    window.deleteModel = async (name) => {
        if (!confirm(`Delete model '${name}'?`)) return;
        try {
            await invoke('delete_model', { name: name });
            loadModels();
        } catch (err) {
            alert(`Delete failed: ${err}`);
        }
    };
});
