use super::*;

fn ac(temp: u32, free: u64) -> Sample {
    Sample {
        ac: true,
        gpu: Some(Gpu {
            temp,
            free,
            total: 6144,
            compute: Compute::Idle,
        }),
    }
}

#[test]
fn thermal_and_vram_limits_have_different_start_and_running_thresholds() {
    assert!(ac(79, 4400).cpu_reason(None).is_none());
    assert!(ac(79, 4399).cpu_reason(None).is_some());
    assert!(ac(79, 600).stop_reason(Some(42)).is_none());
    assert!(ac(79, 255).stop_reason(Some(42)).is_some());
    assert!(!ac(79, 5000).hot());
    for temp in [80, 81] {
        assert!(ac(temp, 5000).hot());
        assert!(ac(temp, 5000).cpu_reason(None).is_some());
        assert!(ac(temp, 5000).stop_reason(Some(42)).is_none());
    }
    assert!(ac(82, 5000).stop_reason(Some(42)).is_some());
    assert!(ac(82, 5000).stop_reason(None).is_none());
    let battery = Sample {
        ac: false,
        ..ac(50, 5000)
    };
    assert!(battery.cpu_reason(None).is_some());
    assert!(battery.stop_reason(Some(42)).is_some());
    assert!(battery.stop_reason(None).is_none());
    let unplugged = Sample {
        ac: true,
        gpu: None,
    };
    assert!(unplugged.cpu_reason(None).is_some());
    assert!(unplugged.stop_reason(Some(42)).is_some());
}

#[test]
fn wddm_foreign_compute_blocks_cuda_even_with_free_vram() {
    let mut sample = ac(54, 5800);
    for source in [Compute::Only(17), Compute::Shared, Compute::Unknown] {
        sample.gpu.as_mut().unwrap().compute = source;
        assert!(sample.cpu_reason(None).is_some());
        assert_eq!(
            sample.stop_reason(Some(42)).is_some(),
            matches!(source, Compute::Unknown)
        );
        assert!(sample.stop_reason(None).is_none());
    }
    sample.gpu.as_mut().unwrap().compute = Compute::Only(42);
    assert!(sample.cpu_reason(None).is_some());
    assert!(sample.stop_reason(Some(42)).is_none());
}

#[test]
fn launch_is_offline_and_clears_inherited_log_targets_and_credentials() {
    for cuda in [false, true] {
        let mut command = Command::new("mock-worker");
        command
            .env("LLAMA_ARG_LOG_FILE", "unexpected.log")
            .env("LLAMA_API_KEY", "inherited")
            .env("LLAMA_ARG_TOOLS", "all")
            .env("LLAMA_ARG_HOST", "0.0.0.0");
        configure(
            &mut command,
            Path::new("."),
            Path::new("model"),
            50001,
            cuda,
        );
        let args: Vec<_> = command.get_args().map(|a| a.to_str().unwrap()).collect();
        for flag in ["--offline", "--log-disable", "--no-webui", "--no-slots"] {
            assert!(args.contains(&flag));
        }
        let threads = if cuda { "6" } else { "4" };
        for flag in ["-t", "-tb"] {
            assert!(args.windows(2).any(|pair| pair == [flag, threads]));
        }
        if cuda {
            assert!(args.windows(2).any(|pair| pair == ["-fa", "off"]));
        }
        assert!(args.windows(2).any(|pair| pair == ["--host", "127.0.0.1"]));
        assert!(!args
            .iter()
            .any(|s| s.starts_with("--api-key") || s.starts_with("--log-file")));
        assert!(!command
            .get_envs()
            .any(|(name, _)| name.to_string_lossy().starts_with("LLAMA_")));
    }
}

#[test]
fn model_leaves_memory_only_after_an_idle_quarter_hour() {
    let resident = fake_resident();
    let first = resident.busy();
    let second = resident.busy();
    drop(first);
    let later = Instant::now() + IDLE;
    assert!(!resident.state().idle(later));
    drop(second);
    assert!(!resident.state().idle(Instant::now()));
    assert!(resident.state().idle(Instant::now() + IDLE));
}

#[test]
fn key_is_fresh_and_loopback_listener_belongs_to_the_expected_pid() {
    let key = api_key().unwrap();
    assert_eq!(key.len(), 64);
    assert!(key.bytes().all(|c| c.is_ascii_hexdigit()));
    assert!(api_key().unwrap() != key);
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    assert!(owns_listener(std::process::id(), port));
    assert!(!owns_listener(0, port));
}

fn fake_command(mode: &Path, port: u16, cuda: bool) -> Result<Command, String> {
    if cuda && mode == Path::new("oom") {
        return Err("Simulated GPU load failure".into());
    }
    let mut command = Command::new(env::current_exe().unwrap());
    command
        .args(["--exact", "resident::tests::mock_process"])
        .env("LP_TEST_MODE", mode)
        .env("LP_TEST_PORT", port.to_string());
    Ok(command)
}

// In the parent test binary this is a no-op. Under a suspended test child it
// emulates only startup and health, using no model, sensor, file or user data.
#[test]
fn mock_process() {
    let Some(port) = env::var("LP_TEST_PORT")
        .ok()
        .and_then(|p| p.parse::<u16>().ok())
    else {
        return;
    };
    let mode = env::var("LP_TEST_MODE").unwrap();
    let key = env::var("LLAMA_API_KEY").unwrap();
    assert!(!env::args().any(|a| a.contains(&key)));
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).unwrap();
    let mut healthy = true;
    for stream in listener.incoming().flatten() {
        let mut reader = BufReader::new(stream);
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap() == 0 {
            continue;
        }
        if line == "Start reply\n" {
            reader.get_mut().write_all(b"First token\n").unwrap();
            line.clear();
            reader.read_line(&mut line).unwrap();
            if line == "Continue\n" {
                reader.get_mut().write_all(b"Last token\n").unwrap();
            }
            continue;
        }
        let health = line.starts_with("GET /health ");
        let mut auth = false;
        loop {
            line.clear();
            if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                break;
            }
            auth |= line.trim_end() == format!("Authorization: Bearer {key}");
        }
        let status = match (health, auth) {
            (true, _) if !healthy || mode == "slow" => 503,
            (false, false) if mode != "unprotected" => 401,
            _ => 200,
        };
        let _ = write!(
            reader.get_mut(),
            "HTTP/1.1 {status} Test\r\nContent-Length: 0\r\n\r\n"
        );
        if mode == "stale" && auth {
            healthy = false;
        }
    }
}

// The named model slot is exclusive even for the fake worker.
static SLOT: Mutex<()> = Mutex::new(());
fn fake_resident() -> Resident {
    Resident {
        root: "ok".into(),
        state: Arc::new(Mutex::new(State::default())),
        startup: Mutex::new(()),
        epoch: AtomicU64::new(0),
        closing: Arc::new(AtomicBool::new(false)),
        monitor: None,
    }
}

#[test]
fn hot_gpu_never_prevents_cpu_replies_or_starts_cuda() {
    let _slot = SLOT.lock().unwrap_or_else(|p| p.into_inner());
    let resident = fake_resident();
    let cancel = AtomicBool::new(false);
    for temp in [80, 81, 82, 83] {
        resident.state().refresh(ac(temp, 5800));
        let endpoint = resident.ensure_with(&cancel, fake_command).unwrap();
        assert_eq!(endpoint.device, "cpu");
        assert_eq!(resident.status()["ready"], true);
        assert_eq!(resident.status()["starts"], 1);
    }
}

#[test]
fn compute_contention_finishes_reply_then_changes_device_on_the_next_request() {
    let _slot = SLOT.lock().unwrap_or_else(|p| p.into_inner());
    let resident = fake_resident();
    let cancel = AtomicBool::new(false);
    resident.state().refresh(ac(58, 5200));
    let gpu = resident.ensure_with(&cancel, fake_command).unwrap();
    assert_eq!(gpu.device, "cuda");
    let socket = TcpStream::connect((Ipv4Addr::LOCALHOST, gpu.port)).unwrap();
    socket
        .set_read_timeout(Some(Duration::from_secs(2)))
        .unwrap();
    let mut reply = BufReader::new(socket);
    reply.get_mut().write_all(b"Start reply\n").unwrap();
    let mut text = String::new();
    reply.read_line(&mut text).unwrap();
    assert_eq!(text, "First token\n");

    let mut busy = ac(68, 600);
    busy.gpu.as_mut().unwrap().compute = Compute::Shared;
    resident.state().refresh(busy);
    assert!(owns_listener(gpu.pid, gpu.port));
    reply.get_mut().write_all(b"Continue\n").unwrap();
    reply.read_line(&mut text).unwrap();
    assert_eq!(text, "First token\nLast token\n");

    // A short overlap between polls must still trigger the queued switch.
    resident.state().refresh(ac(68, 5200));
    let next = resident.ensure_with(&cancel, fake_command).unwrap();
    assert_eq!(next.device, "cpu");
    assert!(!owns_listener(gpu.pid, gpu.port));
    resident.stop();

    for (temp, free) in [(82, 1100), (72, HEADROOM_MIB - 1)] {
        resident.state().refresh(ac(58, 5200));
        let gpu = resident.ensure_with(&cancel, fake_command).unwrap();
        assert_eq!(gpu.device, "cuda");
        let mut critical = ac(temp, free);
        critical.gpu.as_mut().unwrap().compute = Compute::Shared;
        resident.state().refresh(critical);
        assert!(!owns_listener(gpu.pid, gpu.port));
        let cpu = resident.ensure_with(&cancel, fake_command).unwrap();
        assert_eq!(cpu.device, "cpu");
        resident.stop();
    }
}

#[test]
fn mock_job_reuse_stop_restart_cancel_thermal_and_cpu_fallback() {
    let _slot = SLOT.lock().unwrap_or_else(|p| p.into_inner());
    let mut resident = fake_resident();
    let cancel = AtomicBool::new(false);
    resident.state().refresh(ac(62, 5000));
    let first = resident.ensure_with(&cancel, fake_command).unwrap();
    assert_eq!(first.device, "cuda");
    assert!(!resident.status().to_string().contains(&first.key));
    resident.state().refresh(ac(62, 1000));
    let warm = resident.ensure_with(&cancel, fake_command).unwrap();
    assert_eq!(warm.pid, first.pid);
    assert_eq!(resident.status()["starts"], 1);
    resident.state().refresh(ac(80, 1000));
    assert!(owns_listener(first.pid, first.port));
    let cpu = resident.ensure_with(&cancel, fake_command).unwrap();
    assert_eq!(cpu.device, "cpu");
    assert!(!owns_listener(first.pid, first.port));

    resident.stop();
    resident.state().refresh(ac(50, 3200));
    resident.root = "stale".into();
    let stale = resident.ensure_with(&cancel, fake_command).unwrap();
    assert_eq!(stale.device, "cpu");
    let fresh = resident.ensure_with(&cancel, fake_command).unwrap();
    assert!(stale.key != fresh.key);
    assert_eq!(resident.status()["starts"], 4);
    resident.stop();
    assert!(!owns_listener(fresh.pid, fresh.port));

    resident.root = "unprotected".into();
    assert!(resident.ensure_with(&cancel, fake_command).is_err());
    assert_eq!(resident.status()["running"], false);

    resident.root = "slow".into();
    thread::scope(|scope| {
        scope.spawn(|| {
            thread::sleep(Duration::from_millis(150));
            cancel.store(true, Ordering::Release);
        });
        let start = Instant::now();
        assert_eq!(
            resident.ensure_with(&cancel, fake_command).err().as_deref(),
            Some(CANCELLED)
        );
        assert!(start.elapsed() < Duration::from_secs(2));
    });
    assert_eq!(resident.status()["running"], false);

    cancel.store(false, Ordering::Release);
    resident.state().refresh(ac(50, 5000));
    resident.root = "oom".into();
    let cpu = resident.ensure_with(&cancel, fake_command).unwrap();
    assert_eq!(cpu.device, "cpu");
    drop(resident);
    assert!(!owns_listener(cpu.pid, cpu.port));
}
