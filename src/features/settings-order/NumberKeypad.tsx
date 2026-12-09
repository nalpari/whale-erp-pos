// 숫자 키패드 팝업 (SPEC-settings-order 14장). 매장 PC는 터치 우선이라 운영체제 터치 키보드에 기대지 않고 화면에 띄운다.
import { useId, useState } from "react";
import { KEYPAD_TEXTS as K } from "./order-settings-texts";

const MAX_DIGITS = 4;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/** 숫자를 차례로 누른 결과. 첫 입력(fresh)이거나 0뿐이면 새로 쓰고, 4자리를 넘는 자리는 버린다. */
function typeDigits(value: string, keys: string, fresh: boolean) {
  let v = value;
  let first = fresh;
  for (const d of keys) {
    v = first || v === "0" ? d : v.length < MAX_DIGITS ? v + d : v;
    first = false;
  }
  return v;
}

interface Props {
  title: string;
  value: number;
  onConfirm(value: number): void;
  /** [취소] · 팝업 바깥 누르기. 값을 바꾸지 않고 닫는다. */
  onCancel(): void;
}

export function NumberKeypad({ title, value, onConfirm, onCancel }: Props) {
  const titleId = useId();
  const [digits, setDigits] = useState(String(value));
  // 처음 누른 숫자는 지금 값을 새로 쓴다: 900을 300으로 바꾸려고 세 번 지우지 않게 한다.
  const [fresh, setFresh] = useState(true);

  function press(keys: string) {
    setDigits((v) => typeDigits(v, keys, fresh));
    setFresh(false);
  }

  const key =
    "h-16 rounded-xl border-2 border-gray-300 bg-white text-2xl font-bold active:bg-gray-100";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-80 rounded-2xl bg-white p-5 shadow-xl"
      >
        <h2 id={titleId} className="text-xl font-bold">
          {title}
        </h2>
        <p
          role="status"
          className="mt-3 h-14 rounded-xl bg-gray-100 px-4 text-right text-3xl leading-[3.5rem] font-bold"
        >
          {digits}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {KEYS.map((d) => (
            <button
              key={d}
              type="button"
              className={key}
              onClick={() => press(d)}
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            className={`${key} text-lg`}
            onClick={() => {
              setDigits((v) => v.slice(0, -1));
              setFresh(false);
            }}
          >
            {K.clear}
          </button>
          <button type="button" className={key} onClick={() => press("0")}>
            0
          </button>
          {/* 399 · 999 같은 끝 번호를 빨리 넣게: 9를 두 번 누른 것과 같다. */}
          <button type="button" className={key} onClick={() => press("99")}>
            99
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-16 rounded-xl border-2 border-gray-300 bg-white text-xl text-gray-700 active:bg-gray-100"
          >
            {K.cancel}
          </button>
          <button
            type="button"
            disabled={digits === ""}
            onClick={() => onConfirm(Number(digits))}
            className="h-16 rounded-xl bg-blue-600 text-xl font-bold text-white disabled:opacity-40"
          >
            {K.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
