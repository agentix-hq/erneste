//! Offscreen PNGs are written to the ignored workspace target directory.
use erneste_mobile::{view, State, Tab};
use rune::render::{write_png, Gpu, Offscreen, Renderer, OFFSCREEN_FORMAT};
use rune::{Env, Runtime};

#[test]
fn render_screens() {
    let Some(gpu) = Gpu::test_headless() else {
        eprintln!("No headless GPU available; PNG rendering skipped");
        return;
    };
    let output =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/mobile-snapshots");
    std::fs::create_dir_all(&output).unwrap();
    for (name, tab, onboarding) in [
        ("onboarding", Tab::Talk, true),
        ("talk", Tab::Talk, false),
        ("transcripts", Tab::Transcripts, false),
        ("sessions", Tab::Sessions, false),
        ("account", Tab::Account, false),
    ] {
        let state = State {
            tab,
            onboarding,
            ..State::default()
        };
        let mut rt = Runtime::new(state, view, (360.0, 800.0), Env::new(true, 1.0));
        rt.frame(0.0);
        let mut renderer = Renderer::new(&gpu.device, OFFSCREEN_FORMAT);
        let target = Offscreen::new(&gpu.device, 360, 800);
        renderer.render_runtime_to_offscreen(&gpu.device, &gpu.queue, &target, &mut rt);
        let rgba = target.read(&gpu.device);
        assert_eq!(rgba.len(), 360 * 800 * 4);
        assert!(rgba
            .chunks_exact(4)
            .any(|p| p[0] != 20 || p[1] != 20 || p[2] != 19));
        write_png(&output.join(format!("{name}.png")), 360, 800, &rgba).unwrap();
    }
}
