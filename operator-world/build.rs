// Optional native backend: compile the real Praetor package's transport module
// into a static library. The current compiler has an executable-only CLI, so
// use a temporary entry point in OUT_DIR and rename it before linking the crate.
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};
fn run(cmd: &mut Command) -> std::process::Output {
    let result = cmd.output().expect("could not launch compiler tool");
    assert!(result.status.success(), "{cmd:?}\n{}", String::from_utf8_lossy(&result.stderr));
    result
}
fn main() {
    if env::var_os("CARGO_FEATURE_METAL_PREVIEW").is_some() {
        build_metal();
    }
    if env::var_os("CARGO_FEATURE_FLUX_BENCH").is_some() {
        build_flux_c();
    }
    let module = Path::new("praetor/boxel_operator/src/transport.lang");
    println!("cargo:rerun-if-changed={}", module.display());
    for var in ["OURC", "PRAETOR_RUNTIME", "CC", "AR"] {
        println!("cargo:rerun-if-env-changed={var}");
    }
    if env::var_os("CARGO_FEATURE_PRAETOR").is_none() {
        return;
    }
    assert_eq!(
        env::var("HOST").unwrap(),
        env::var("TARGET").unwrap(),
        "Praetor backend currently builds for the host only"
    );
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let source = out.join("transport.lang");
    let ir = out.join("transport.ll");
    let object = out.join("transport.o");
    fs::write(&source, format!("{}\nfn main() -> i32 {{ return 0; }}\n", fs::read_to_string(module).unwrap())).unwrap();
    let ourc = env::var("OURC").unwrap_or_else(|_| "ourc".into());
    let compiled = run(Command::new(ourc).arg(&source).arg("--show-llvm"));
    let text = String::from_utf8(compiled.stdout).unwrap();
    assert!(text.contains("define void @boxel_transport_brick") && text.contains("define void @boxel_shave_brick") && text.contains("define void @prism_exchange_pairs"));
    fs::write(&ir, text.replace("@main(", "@boxel_operator_unused_entry(")).unwrap();
    let cc = env::var("CC").unwrap_or_else(|_| "clang".into());
    run(Command::new(&cc).args(["-O3", "-Wno-override-module", "-c"]).arg(&ir).arg("-o").arg(&object));
    // Use the installed compiler runtime for bounds/shift failures, without
    // bypassing the checks in the generated kernel.
    let runtime = env::var_os("PRAETOR_RUNTIME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env::var_os("HOME").unwrap()).join("Praetor/compiler/runtime"));
    let runtime_object = out.join("runtime.o");
    run(Command::new(&cc).args(["-O3", "-c"]).arg(runtime.join("mmlrt_common.c")).arg("-o").arg(&runtime_object));
    let archive = out.join("libboxel_operator.a");
    let ar = env::var("AR").unwrap_or_else(|_| "ar".into());
    run(Command::new(ar).arg("crs").arg(&archive).arg(&object).arg(&runtime_object));
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=boxel_operator");
}

fn build_metal() {
    println!("cargo:rerun-if-changed=metal/bridge.m");
    println!("cargo:rerun-if-changed=metal/scene.metal");
    assert_eq!(env::var("CARGO_CFG_TARGET_OS").unwrap(), "macos", "Metal preview needs macOS");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let object = out.join("metal_bridge.o");
    let archive = out.join("libboxel_metal_preview.a");
    let cc = env::var("CC").unwrap_or_else(|_| "clang".into());
    run(Command::new(cc).args(["-O3", "-fobjc-arc", "-c", "metal/bridge.m", "-o"]).arg(&object));
    let ar = env::var("AR").unwrap_or_else(|_| "ar".into());
    run(Command::new(ar).arg("crs").arg(&archive).arg(&object));
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=boxel_metal_preview");
    for framework in ["Foundation", "Metal"] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
}

fn build_flux_c() {
    println!("cargo:rerun-if-changed=examples/flux_reference.c");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let object = out.join("flux_reference.o");
    let archive = out.join("libprism_flux_reference.a");
    let cc = env::var("CC").unwrap_or_else(|_| "clang".into());
    run(Command::new(cc).args(["-O3", "-c", "examples/flux_reference.c", "-o"]).arg(&object));
    let ar = env::var("AR").unwrap_or_else(|_| "ar".into());
    run(Command::new(ar).arg("crs").arg(&archive).arg(&object));
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=prism_flux_reference");
}
