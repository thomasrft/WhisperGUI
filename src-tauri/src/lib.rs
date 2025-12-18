use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
// use std::sync::{Arc, Mutex};
use tauri::{Emitter, State};
// use tauri_plugin_shell::process::CommandEvent;
use tauri_plugin_shell::ShellExt;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

// State to handle cancellation if needed (primitive for now)
struct TranscriptionState {
    // abort_flag: Arc<Mutex<bool>>, // Removed unused warning
}

#[derive(Serialize, Deserialize)]
struct ModelInfo {
    name: String,
    installed: bool,
    size: Option<u64>,
}

#[derive(Serialize, Deserialize)]
struct FileInfo {
    name: String,
    size: u64,
}

// #[derive(Serialize, Deserialize, Default)]
// struct AdvancedOptions {
//    language: Option<String>,
//    translate: Option<bool>,
// We can add more specific whisper-rs params later
//}

fn get_cache_dir() -> PathBuf {
    dirs::home_dir()
        .expect("Could not find HOME directory")
        .join(".cache")
        .join("whisper-rs")
}

fn get_model_url(name: &str) -> Option<String> {
    let base = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";
    match name {
        "tiny" => Some(format!("{}/ggml-tiny.bin", base)),
        "tiny.en" => Some(format!("{}/ggml-tiny.en.bin", base)),
        "base" => Some(format!("{}/ggml-base.bin", base)),
        "base.en" => Some(format!("{}/ggml-base.en.bin", base)),
        "small" => Some(format!("{}/ggml-small.bin", base)),
        "small.en" => Some(format!("{}/ggml-small.en.bin", base)),
        "medium" => Some(format!("{}/ggml-medium.bin", base)),
        "medium.en" => Some(format!("{}/ggml-medium.en.bin", base)),
        "large-v1" => Some(format!("{}/ggml-large-v1.bin", base)),
        "large-v2" => Some(format!("{}/ggml-large-v2.bin", base)),
        "large-v3" => Some(format!("{}/ggml-large-v3.bin", base)),
        _ => None,
    }
}

#[tauri::command]
async fn get_model_list() -> Result<Vec<ModelInfo>, String> {
    let cache_dir = get_cache_dir();
    let known_models = vec![
        "tiny",
        "tiny.en",
        "base",
        "base.en",
        "small",
        "small.en",
        "medium",
        "medium.en",
        "large-v1",
        "large-v2",
        "large-v3",
    ];

    let mut info_list = Vec::new();
    for name in known_models {
        let filename = format!("ggml-{}.bin", name);
        let path = cache_dir.join(&filename);
        let installed = path.exists();
        let size = if installed {
            std::fs::metadata(&path).ok().map(|m| m.len())
        } else {
            None
        };

        info_list.push(ModelInfo {
            name: name.to_string(),
            installed,
            size,
        });
    }

    Ok(info_list)
}

#[tauri::command]
async fn download_model(app: tauri::AppHandle, name: String) -> Result<String, String> {
    let url = get_model_url(&name).ok_or("Unknown model name")?;
    let cache_dir = get_cache_dir();
    std::fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;

    let filename = format!("ggml-{}.bin", name);
    let path = cache_dir.join(&filename);
    let temp_path = cache_dir.join(format!("{}.part", filename));

    let client = reqwest::Client::new();
    let res = client.get(&url).send().await.map_err(|e| e.to_string())?;

    // Simple download without progress bar for now, or minimal logging
    let total_size = res.content_length().unwrap_or(0);

    let mut file = File::create(&temp_path).map_err(|e| e.to_string())?;
    let mut stream = res.bytes_stream();

    use futures_util::StreamExt;
    let mut downloaded: u64 = 0;

    while let Some(item) = stream.next().await {
        let chunk = item.map_err(|e| e.to_string())?;
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        downloaded += chunk.len() as u64;

        // Emit progress if we wanted to (optional)
        if total_size > 0 {
            let _ = app.emit(
                "download_progress",
                (downloaded as f64 / total_size as f64) * 100.0,
            );
        }
    }

    std::fs::rename(temp_path, path).map_err(|e| e.to_string())?;
    Ok(format!("Downloaded {}", name))
}

#[tauri::command]
async fn delete_model(name: String) -> Result<String, String> {
    let cache_dir = get_cache_dir();
    let filename = format!("ggml-{}.bin", name);
    let path = cache_dir.join(&filename);

    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
        Ok(format!("Deleted {}", name))
    } else {
        Err("Model not found".to_string())
    }
}

#[tauri::command]
async fn get_file_info(path: String) -> Result<FileInfo, String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err("File does not exist".to_string());
    }
    let metadata = std::fs::metadata(p).map_err(|e| e.to_string())?;
    let name = p
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    Ok(FileInfo {
        name,
        size: metadata.len(),
    })
}

#[tauri::command]
async fn transcribe(
    app: tauri::AppHandle,
    _state: State<'_, TranscriptionState>,
    file_path: String,
    model_size: String,
    _task: String,
    language: Option<String>,
) -> Result<serde_json::Value, String> {
    let cache_dir = get_cache_dir();
    let model_filename = format!("ggml-{}.bin", model_size);
    let model_path = cache_dir.join(&model_filename);

    if !model_path.exists() {
        return Err(format!(
            "Model {} not installed. Please download it first.",
            model_size
        ));
    }

    // 1. Convert audio to 16kHz mono WAV using bundled ffmpeg
    // Unique temp file
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let temp_wav = std::env::temp_dir().join(format!("whisper_temp_{}.wav", timestamp));

    // Construct ffmpeg command via Shell plugin (sidecar)
    // Note: sidecar command name is just "ffmpeg" as defined in tauri.conf.json
    let shell = app.shell();
    let output = shell
        .sidecar("ffmpeg")
        .map_err(|e| format!("Failed to create sidecar command: {}", e))?
        .args([
            "-i",
            &file_path,
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            temp_wav.to_string_lossy().as_ref(),
            "-y", // overwrite
        ])
        .output()
        .await
        .map_err(|e| format!("FFmpeg failed: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("FFmpeg conversion failed: {}", stderr));
    }

    // 2. Load Audio
    let mut reader =
        hound::WavReader::open(&temp_wav).map_err(|e| format!("Failed to read WAV: {}", e))?;
    // We know it's 16-bit signed from ffmpeg args
    let audio_data: Vec<f32> = reader
        .samples::<i16>()
        .map(|s| s.map(|s| s as f32 / 32768.0).unwrap_or(0.0))
        .collect();

    // Cleanup temp wav
    let _ = std::fs::remove_file(temp_wav);

    // 3. Load Model & Transcribe
    let ctx = WhisperContext::new_with_params(
        model_path.to_string_lossy().as_ref(),
        WhisperContextParameters::default(),
    )
    .map_err(|e| format!("Failed to load model: {}", e))?;

    let mut state_w = ctx
        .create_state()
        .map_err(|e| format!("Failed to create state: {}", e))?;

    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);

    if let Some(ref lang) = language {
        if !lang.is_empty() {
            params.set_language(Some(lang));
        }
    }

    // Segment callback to emit realtime updates
    // Note: This needs to be thread-safe. `params` cannot easily hold a closure capturing `app`
    // because `FullParams` lifetime issues.
    // Usually validation uses `state.full_parallel` or just batches.
    // For now, let's just run it synchronously (blocking the thread, but we are in async fn so careful).
    // Actually, `state.full` is blocking.
    // To support realtime tokens, we'd need to use the callbacks with C-compatible pointers or careful rust closure binding provided by whisper-rs features.
    // Simplify: Just run it. We lose realtime updates but gain standalone.
    // WE CAN emit "Transcription started..."

    let _ = app.emit("transcription_output", "Transcription started...\n");

    state_w
        .full(params, &audio_data[..])
        .map_err(|e| format!("Whisper error: {}", e))?;

    // 4. Collect results
    let num_segments = state_w.full_n_segments().map_err(|e| e.to_string())?;
    let mut results = Vec::new();
    let mut full_text = String::new();

    for i in 0..num_segments {
        let segment = state_w
            .full_get_segment_text(i)
            .map_err(|e| e.to_string())?;
        let start = state_w.full_get_segment_t0(i).map_err(|e| e.to_string())?;
        let end = state_w.full_get_segment_t1(i).map_err(|e| e.to_string())?;

        let line = format!("[{} - {}]: {}\n", start, end, segment);
        let _ = app.emit("transcription_output", &line); // streaming segments at least
        full_text.push_str(&segment);

        results.push(serde_json::json!({
            "start": start,
            "end": end,
            "text": segment
        }));
    }

    Ok(serde_json::json!({
        "text": full_text,
        "segments": results
    }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(TranscriptionState {
            // abort_flag: Arc::new(Mutex::new(false))
        })
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            transcribe,
            // check_dependencies, // REMOVED
            // install_dependency, // REMOVED
            get_model_list,
            download_model,
            delete_model,
            get_file_info,
            // stop_transcription
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
