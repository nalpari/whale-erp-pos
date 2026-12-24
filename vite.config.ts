import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
// @types/node를 추가하지 않기 위해 Tauri 템플릿처럼 타입 오류를 의도적으로 무시한다.
// 나중에 @types/node를 추가하면 이 지시어가 "사용되지 않음" 오류를 내므로 함께 지운다.
// @ts-expect-error @types/node가 없어 node:process 타입을 찾지 못한다
import process from "node:process";
import {
  isAllowedServerUrl,
  storeBuildProblems,
} from "./src/app/mocked-features.ts";

const host = process.env.TAURI_DEV_HOST;

// 설정 항목 설명: https://vite.dev/config/
// 서버 주소. 개발 서버 프록시(계획 3장), __POS_HAS_SERVER__, 매장용 검사에 쓴다.
const apiBaseUrl: string = process.env.POS_API_BASE_URL ?? "";

// 기본은 시험용이다. 매장용은 POS_BUILD=store 를 직접 넣어야 하고, 조건이 어긋나면 빌드를 멈춘다 (계획 4.3).
const buildKind: string = process.env.POS_BUILD ?? "";
const storeBuild = buildKind === "store";

export default defineConfig(({ command, mode }) => {
  // 오타(Store 등)가 조용히 시험용이 되지 않게 멈춘다.
  if (command === "build" && !["", "test", "store"].includes(buildKind))
    throw new Error("POS_BUILD는 비우거나 test · store 중 하나여야 한다");
  if (command === "build" && storeBuild) {
    const problems = storeBuildProblems(apiBaseUrl);
    if (problems.length > 0)
      throw new Error(`매장용 빌드를 만들 수 없다. ${problems.join(" / ")}`);
  }
  // 시험용 빌드 · 개발 실행도 같다. 테스트는 늘 모의 서버라 보지 않는다.
  if (mode !== "test" && apiBaseUrl && !isAllowedServerUrl(apiBaseUrl))
    throw new Error(
      "POS_API_BASE_URL은 https 주소여야 한다 (http는 127.0.0.1 · localhost · [::1]만)",
    );
  return {
    plugins: [react(), tailwindcss()],

    // 테스트는 셸에 서버 주소가 있어도 늘 모의 서버로 돈다.
    define: {
      __POS_HAS_SERVER__: JSON.stringify(mode !== "test" && apiBaseUrl !== ""),
      // 셸에 POS_BUILD=store 가 남아 있어도 개발 · 테스트는 매장용이 아니다.
      __POS_STORE_BUILD__: JSON.stringify(command === "build" && storeBuild),
    },

    // Tauri 템플릿 기본값. 조건 없이 모든 Vite 실행(`pnpm dev` 포함)에 적용된다.
    // 1은 dev · build 모두에, 2 · 3은 개발 서버에만 해당한다.
    // 1. Rust 오류 메시지가 지워지지 않게 화면을 비우지 않는다.
    clearScreen: false,
    // 2. Tauri는 고정 포트(tauri.conf.json의 devUrl)를 기대하므로 포트가 사용 중이면 실패시킨다.
    server: {
      port: 1420,
      strictPort: true,
      host: host || false,
      proxy: apiBaseUrl
        ? { "/pickup/pos": { target: apiBaseUrl, changeOrigin: true } }
        : undefined,
      hmr: host
        ? {
            protocol: "ws",
            host,
            port: 1421,
          }
        : undefined,
      watch: {
        // 3. Rust 쪽 변경으로 화면이 다시 빌드되지 않게 src-tauri는 감시하지 않는다.
        ignored: ["**/src-tauri/**"],
      },
    },

    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
    },
  };
});
