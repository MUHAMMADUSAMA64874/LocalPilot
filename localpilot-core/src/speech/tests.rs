use super::*;

fn request(speech: &Speech, req: Value) -> Result<Value, String> {
    speech.run(&req, &Stop::default(), |_, _| {
        panic!("Unexpected speech event")
    })
}

#[test]
fn pcm_is_bounded_little_endian_and_must_be_complete() {
    let block = samples(&json!({"pcm":STANDARD.encode([0, 0x80, 0, 0, 0xff, 0x7f])})).unwrap();
    assert_eq!(&*block, &[-1.0, 0.0, 32767.0 / 32768.0]);
    for value in ["", "not audio", "AA=="] {
        assert!(samples(&json!({"pcm":value})).is_err());
    }
    assert_eq!(
        samples(&json!({"pcm":STANDARD.encode(vec![0;2*MAX_SAMPLES])}))
            .unwrap()
            .len(),
        MAX_SAMPLES
    );
    assert!(samples(&json!({"pcm":STANDARD.encode(vec![0;2*MAX_SAMPLES+2])})).is_err());
}

#[test]
fn invalid_or_cancelled_requests_never_start_a_model() {
    let speech = Speech::new(PathBuf::new());
    let audio = STANDARD.encode(vec![0; 9600]);
    assert!(request(
        &speech,
        json!({"op":"asr","pcm":audio,"language":"invalid"})
    )
    .is_err());
    assert!(request(&speech, json!({"op":"asr","pcm":"AAA=","language":"ur"})).is_err());
    assert!(request(&speech, json!({"op":"chat"})).is_err());
    let stop = Stop::default();
    stop.cancel();
    for op in ["asr", "vad", "vadReset"] {
        let req = json!({"op":op,"language":"both","pcm":audio});
        assert!(speech.run(&req, &stop, |_, _| {}).is_err());
    }
    for lane in [&speech.ur, &speech.hi, &speech.vad] {
        assert!(lane.worker.lock().unwrap().is_none());
    }
}

#[test]
fn parallel_results_keep_both_and_tie_break_deterministically() {
    let mut ur = Candidate {
        lang: "ur",
        text: "اردو".into(),
        elapsed: 1,
        score: None,
    };
    let hi = Candidate {
        lang: "hi",
        text: "हिंदी".into(),
        elapsed: 2,
        score: Some(-0.9),
    };
    assert_eq!(choose(&ur, &hi, "ur").lang, "ur");
    assert_eq!(choose(&ur, &hi, "hi").lang, "hi");
    ur.score = Some(-0.2);
    assert_eq!(choose(&ur, &hi, "hi").lang, "ur");
    ur.text.clear();
    assert_eq!(choose(&ur, &hi, "ur").lang, "hi");
}

fn project() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_owned()
}

fn clip(id: &str) -> Vec<u8> {
    let wav = std::fs::read(
        project()
            .join("reports/organizer/speech")
            .join(format!("{id}.wav")),
    )
    .unwrap();
    assert_eq!(&wav[36..40], b"data");
    assert_eq!(&wav[22..28], [1, 0, 128, 62, 0, 0]);
    assert_eq!(&wav[34..36], [16, 0]);
    wav[44..].to_vec()
}

#[test]
#[ignore = "Runs the pinned ASR and VAD models against synthetic audio only."]
fn native_synthetic_smoke() {
    let speech = Speech::new(project());
    let pcm = clip("count");
    let reset = request(&speech, json!({"op":"vadReset"})).unwrap();
    assert_eq!(reset, json!({"speech":false,"ended":false}));
    let mut heard = false;
    let mut ended = 0;
    let mut audio = pcm.clone();
    audio.extend(vec![0; RATE * 3]);
    for part in audio.chunks(2 * 733) {
        let value = request(&speech, json!({"op":"vad","pcm":STANDARD.encode(part)})).unwrap();
        heard |= value["speech"] == true;
        ended += usize::from(value["ended"] == true);
    }
    assert!(heard && ended >= 1);
    let results = request(
        &speech,
        json!({"op":"asr","language":"both","pcm":STANDARD.encode(&pcm)}),
    )
    .unwrap();
    assert_eq!(results["candidates"].as_array().unwrap().len(), 2);
    assert!(results["text"].as_str().is_some_and(|s| !s.is_empty()));
    println!("{}", results);
}

#[test]
#[ignore = "Measures the ten fixed organizer clips with the local models."]
fn compare_synthetic() {
    let speech = Speech::new(project());
    for id in [
        "count", "organize", "pdf", "photos", "folder", "undo", "negative", "named", "videos",
        "advice",
    ] {
        let pcm = clip(id);
        let mut runs = Vec::new();
        for lang in ["ur", "hi", "both"] {
            let result = request(
                &speech,
                json!({"op":"asr","language":lang,"pcm":STANDARD.encode(&pcm)}),
            )
            .unwrap();
            runs.push(result);
        }
        let mut cut = pcm.len();
        while cut >= 2 && i16::from_le_bytes([pcm[cut - 2], pcm[cut - 1]]).unsigned_abs() < 192 {
            cut -= 2;
        }
        let mut audio = pcm[..cut].to_vec();
        audio.extend(vec![0; RATE * 3]);
        request(&speech, json!({"op":"vadReset"})).unwrap();
        let mut events = Vec::new();
        let mut heard = false;
        let mut last = None;
        let mut samples = 0;
        for part in audio.chunks(2 * 3 * FRAME) {
            samples += part.len() / 2;
            let value = request(&speech, json!({"op":"vad","pcm":STANDARD.encode(part)})).unwrap();
            if value["speech"] == true {
                heard = true;
            }
            if value["ended"] == true {
                last = Some((samples as i64 - (cut / 2) as i64) * 1000 / RATE as i64);
                events.push(last.unwrap());
            }
        }
        println!(
            "SYNTHETIC {}",
            json!({"id":id,"durationMs":pcm.len()/32,
            "asr":runs,"vad":{"heard":heard,"endMs":last,"turnOffsetsMs":events}})
        );
    }
}

#[test]
#[ignore = "Streams a repeated synthetic phrase through the real VAD for over 35 seconds."]
fn native_continuous_turn_and_reset() {
    let speech = Speech::new(project());
    let pcm = clip("count");
    let active = |part: &[u8]| i16::from_le_bytes([part[0], part[1]]).unsigned_abs() >= 512;
    let from = pcm.chunks_exact(2).position(active).unwrap() * 2;
    let until = (pcm.chunks_exact(2).rposition(active).unwrap() + 1) * 2;
    let phrase = &pcm[from..until];
    let mut audio = Vec::new();
    while audio.len() < 35 * RATE * 2 {
        audio.extend_from_slice(phrase);
    }
    let length = audio.len();
    audio.extend(vec![0; 3 * RATE]);
    let mut ends = 0;
    let mut first_speech = false;
    let mut bytes = 0;
    request(&speech, json!({"op":"vadReset"})).unwrap();
    for frame in audio.chunks(FRAME * 6) {
        let result = request(&speech, json!({"op":"vad","pcm":STANDARD.encode(frame)})).unwrap();
        bytes += frame.len();
        first_speech |= result["speech"] == true;
        if result["ended"] == true {
            assert!(bytes >= length, "Premature endpoint at {} ms", bytes / 32);
            ends += 1;
        }
    }
    assert!(first_speech);
    assert_eq!(ends, 1);
    // Reset invalidates all frame remainders, activity history and segments.
    request(&speech, json!({"op":"vad","pcm":STANDARD.encode(phrase)})).unwrap();
    request(&speech, json!({"op":"vadReset"})).unwrap();
    let empty = request(
        &speech,
        json!({"op":"vad","pcm":STANDARD.encode(vec![0;2*RATE])}),
    )
    .unwrap();
    assert_eq!(empty, json!({"speech":false,"ended":false}));
    println!("Continuous synthetic voice {} ms, one turn", length / 32);
}

#[test]
#[ignore = "Ten synthetic WAVs, delivered as 320-byte WASAPI-style packets."]
fn native_wasapi_packet_sizes() {
    let speech = Speech::new(project());
    for id in [
        "count", "organize", "pdf", "photos", "folder", "undo", "negative", "named", "videos",
        "advice",
    ] {
        let mut audio = clip(id);
        let mut cut = audio.len();
        while cut >= 2 && i16::from_le_bytes([audio[cut - 2], audio[cut - 1]]).unsigned_abs() < 192
        {
            cut -= 2;
        }
        audio.resize((audio.len() + RATE * 2).div_ceil(320) * 320, 0);
        request(&speech, json!({"op":"vadReset"})).unwrap();
        let mut heard = false;
        let mut endpoints = Vec::new();
        let mut gaps = 0;
        for (i, packet) in audio.chunks_exact(320).enumerate() {
            let frame =
                request(&speech, json!({"op":"vad","pcm":STANDARD.encode(packet)})).unwrap();
            if frame["ended"] == true {
                endpoints.push(((i + 1) as i64 * 320 - cut as i64) / 32);
            }
            if heard && endpoints.is_empty() && frame["speech"] != true {
                gaps += 1;
            }
            heard |= frame["speech"] == true;
        }
        println!(
            "PACKET {}",
            json!({"id":id,"heard":heard,"gaps":gaps,"endpointsMs":endpoints})
        );
        assert!(heard && gaps == 0 && endpoints.len() == 1);
        assert!((500..=700).contains(&endpoints[0]));
    }
}
