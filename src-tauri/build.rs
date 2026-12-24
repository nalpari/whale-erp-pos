fn main() {
    // 서버 주소는 `option_env!`로 굳힌다. 주소만 바꿔도 다시 빌드되게 한다.
    println!("cargo:rerun-if-env-changed=POS_API_BASE_URL");
    tauri_build::build()
}
