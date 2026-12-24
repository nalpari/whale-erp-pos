import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("App", () => {
  it("브라우저(비 Tauri)에서도 로그인 전 화면을 그린다", () => {
    render(<App />);

    expect(screen.getByText("픽업오더 주문접수")).toBeInTheDocument();
    expect(screen.getByText("로그인 후 이용해주세요.")).toBeInTheDocument();
  });

  it("서버 주소가 없으면 점포번호 탭이 보인다", async () => {
    render(<App />);

    expect(
      await screen.findByRole("tab", { name: "점포번호로 로그인" }),
    ).toBeInTheDocument();
  });
});
