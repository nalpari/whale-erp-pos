// 환경설정 > 주문설정 화면 (SPEC-settings-order). 열 때 서버에서 읽고, 분 값은 바꾸면 바로 서버에 저장한다 (위젯 · 프린터설정과 같은 방식).
// 픽업번호 번호대는 시작 · 끝이 서로 묶여 있어(시작 < 끝, 100개 이상) 칸마다 바로 저장하지 않고 [저장]을 누를 때 저장한다(한 칸만 바꿔도 된다, 14장).
// 두 계정 모두 바꿀 수 있다 (스펙 2장). 점포 단위 값이라 이 PC에는 저장하지 않는다.
import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, startOfDay } from "../../shared/date-days";
import {
  ORDER_SETTING_MINUTES,
  pickupRangeError,
  type LoadedOrderSettings,
  type OrderSettingMinutes,
  type OrderSettingsApi,
  type PickupRange,
} from "../../shared/api/order-settings";
import {
  RequestTimeoutError,
  withTimeout,
} from "../../shared/api/with-timeout";
import { errorSummary } from "../../shared/error-summary";
import { logInfo } from "../../shared/log/log";
import { logMessages } from "../../shared/log/log-messages";
import { Toast } from "../../shared/ui/Toast";
import { NumberKeypad } from "./NumberKeypad";
import { ORDER_SETTINGS_TEXTS as T } from "./order-settings-texts";

type MinutesItem = "autoCancelMinutes" | "arrivalMinMinutes";

/** 0시 다시 읽기가 실패했을 때 다시 시도하는 간격. */
export const MIDNIGHT_RETRY_MS = 30_000;
type Item = MinutesItem | "pickupRange";

const sameRange = (a: PickupRange, b: PickupRange) =>
  a.start === b.start && a.end === b.end;

function logFailure(action: "load" | "save", error: unknown) {
  void logInfo(
    logMessages.orderSettingsFailed(
      action,
      error instanceof RequestTimeoutError,
      errorSummary(error).name,
    ),
  );
}

interface Props {
  api: OrderSettingsApi;
  /** 저장 요청이 가는 중인지 알린다. 그동안 탭 이동을 막아, 다시 열어 겹쳐 저장하거나 결과 토스트를 놓치지 않게 한다 (매장정보와 같음). */
  onSavingChange(saving: boolean): void;
}

export function OrderSettingsScreen({ api, onSavingChange }: Props) {
  const [settings, setSettings] = useState<LoadedOrderSettings | null>(null);
  // 번호대 두 칸에 넣는 중인 값. [저장]을 눌러야 서버로 간다.
  const [draft, setDraft] = useState<PickupRange | null>(null);
  const [keypad, setKeypad] = useState<keyof PickupRange | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [toast, setToast] = useState<{ id: number; message: string } | null>(
    null,
  );
  // 마지막으로 서버에서 확인한 값(읽기 · 저장 성공 · 시간 초과 뒤 다시 읽기). 저장 실패 때 이 값으로 되돌린다.
  const savedRef = useRef<LoadedOrderSettings | null>(null);
  // 저장은 한 번에 하나만 보낸다: 요청이 겹치면 서버가 처리한 순서와 화면 값이 어긋날 수 있다(자동 취소 = 환불 시각이라 어긋나면 안 된다).
  const [saving, setSaving] = useState(false);

  // 최신 콜백을 ref에 두어, 부모가 렌더마다 새 함수를 넘겨도 아래 효과가 다시 돌지 않게 한다.
  const onSavingRef = useRef(onSavingChange);
  useEffect(() => {
    onSavingRef.current = onSavingChange;
  });
  useEffect(() => {
    onSavingRef.current(saving);
  }, [saving]);
  useEffect(() => () => onSavingRef.current(false), []);

  // 서버에서 다시 읽어 저장된 값 · 오늘 번호대를 맞춘다. 넣는 중인 칸(draft)은 건드리지 않는다. 실패하면 fallback을 확인된 값으로 둔다.
  const reloadServer = useCallback(
    (fallback: LoadedOrderSettings, done: (ok: boolean) => void) => {
      withTimeout((async () => api.load())()).then(
        (loaded) => {
          savedRef.current = loaded;
          setSettings(loaded);
          done(true);
        },
        (error: unknown) => {
          logFailure("load", error);
          savedRef.current = fallback;
          setSettings(fallback);
          done(false);
        },
      );
    },
    [api],
  );

  // 화면을 연 채 로컬 0시가 지나면 서버의 오늘 번호대가 바뀌므로 다시 읽는다(「내일 0시부터」 안내 갱신, 14장).
  // 다음 0시까지 남은 시간을 Date로 그때그때 계산한다: 절전 · 시계 변경으로 일찍 깨면 남은 만큼 다시 기다린다.
  const [midnightDue, setMidnightDue] = useState(false);
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | undefined;
    function arm() {
      const target = addDays(startOfDay(Date.now()), 1);
      const wait = () => {
        const left = target - Date.now();
        if (left > 0) {
          id = setTimeout(wait, left);
          return;
        }
        setMidnightDue(true);
        arm();
      };
      wait();
    }
    arm();
    return () => clearTimeout(id);
  }, []);
  // 저장 중이면 저장이 끝난 뒤 읽는다. 읽는 동안도 저장 중으로 두어 겹쳐 저장 · 겹쳐 읽지 않게 한다.
  // 실패하면 MIDNIGHT_RETRY_MS 뒤 다시 읽고, 성공하면 멈춘다(안 그러면 다음 0시까지 옛 안내가 남는다).
  const [retryWait, setRetryWait] = useState(false);
  useEffect(() => {
    const saved = savedRef.current;
    if (!midnightDue || retryWait || saving || !saved) return;
    setSaving(true);
    reloadServer(saved, (ok) => {
      setSaving(false);
      if (ok) setMidnightDue(false);
      else setRetryWait(true);
    });
  }, [midnightDue, retryWait, saving, reloadServer]);
  useEffect(() => {
    if (!retryWait) return;
    const id = setTimeout(() => setRetryWait(false), MIDNIGHT_RETRY_MS);
    return () => clearTimeout(id);
  }, [retryWait]);

  useEffect(() => {
    let current = true;
    // async로 감싸, 구현이 Promise 대신 바로 던져도 읽기 실패 길로 간다.
    withTimeout((async () => api.load())()).then(
      (loaded) => {
        if (!current) return;
        savedRef.current = loaded;
        setSettings(loaded);
        setDraft(loaded.pickupRange);
      },
      (error: unknown) => {
        logFailure("load", error);
        if (current) setLoadFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [api, reloadSeq]);

  if (loadFailed) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <p className="text-xl text-gray-700">{T.loadFailed}</p>
        <button
          type="button"
          onClick={() => {
            setLoadFailed(false);
            setReloadSeq((n) => n + 1);
          }}
          className="h-14 rounded-xl bg-blue-600 px-8 text-xl font-bold text-white"
        >
          {T.retry}
        </button>
      </div>
    );
  }
  if (!settings || !draft) {
    return (
      <p role="status" className="p-8 text-xl text-gray-500">
        {T.loading}
      </p>
    );
  }
  const shown = settings;
  const rangeError = pickupRangeError(draft);
  const canSaveRange =
    !saving && rangeError === null && !sameRange(draft, shown.pickupRange);

  function save(item: Item, next: LoadedOrderSettings) {
    setSaving(true);
    // 분 값은 바로 보여 주고(실패면 되돌림), 번호대는 서버가 확인한 뒤에만 바꾼다: 「내일 0시부터」 안내가 저장 전에 뜨지 않게.
    if (item !== "pickupRange") setSettings(next);
    // 서버에는 저장할 칸만 보낸다(오늘 번호대는 서버가 정하는 값).
    const { autoCancelMinutes, arrivalMinMinutes, pickupRange } = next;
    const payload = { autoCancelMinutes, arrivalMinMinutes, pickupRange };
    withTimeout((async () => api.save(payload))()).then(
      () => {
        void logInfo(
          item === "pickupRange"
            ? logMessages.orderSettingsPickupRangeSaved(next.pickupRange)
            : logMessages.orderSettingsSaved(item, next[item]),
        );
        // 저장 응답에는 오늘 번호대가 없어, 서버가 확인한 값으로 「내일 0시부터」 안내를 맞추려 다시 읽는다(실패하면 보낸 값을 둔다).
        // 토스트와 같은 렌더에서 풀어, 「저장되었습니다」가 보이는데 선택지가 아직 막혀 있는 틈을 없앤다.
        reloadServer(next, () => {
          setSaving(false);
          setToast({ id: Date.now(), message: T.saved });
        });
      },
      (error: unknown) => {
        logFailure("save", error);
        setToast({ id: Date.now(), message: T.saveFailed });
        // 넣던 번호대 두 칸(draft)은 어느 실패에도 지우지 않는다: 다시 [저장]만 누르면 되게 한다 (14장, 사용자 결정 A-2).
        // 시간 초과 뒤 다시 읽은 값이 넣던 값과 같으면 [저장]이 흐려져 저장된 것으로 보이고, 다르면 그대로 눌린다.
        const saved = savedRef.current;
        if (!(error instanceof RequestTimeoutError) && saved) {
          setSettings(saved);
          setSaving(false);
          return;
        }
        // 시간 초과면 서버에는 저장됐을 수 있어, 추측으로 되돌리지 않고 다시 읽어 실제 값을 보인다 (13장 F).
        // 다시 읽는 동안에도 저장 중으로 두어 선택지 · 탭 이동을 막는다.
        if (saved) reloadServer(saved, () => setSaving(false));
      },
    );
  }

  function change(item: MinutesItem, minutes: OrderSettingMinutes) {
    if (saving || shown[item] === minutes) return;
    save(
      item,
      item === "autoCancelMinutes"
        ? { ...shown, autoCancelMinutes: minutes }
        : { ...shown, arrivalMinMinutes: minutes },
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-gray-50 p-4">
      <h2 className="text-2xl font-bold">{T.title}</h2>
      {(["autoCancelMinutes", "arrivalMinMinutes"] as const).map((item) => {
        const texts =
          item === "autoCancelMinutes" ? T.autoCancel : T.arrivalMin;
        return (
          <fieldset
            key={item}
            disabled={saving}
            className="flex flex-col gap-2 rounded-2xl bg-white px-4 py-3"
          >
            <legend className="float-left mb-2 w-full text-xl font-bold">
              {texts.label}
            </legend>
            <div className="flex flex-wrap gap-2">
              {ORDER_SETTING_MINUTES.map((m) => (
                // 줄 전체를 눌러도 되게 라디오를 버튼 모양 라벨 안에 둔다 (터치 우선, 44px 이상).
                <label
                  key={m}
                  className="flex min-h-12 min-w-24 items-center justify-center gap-2 rounded-xl border-2 border-gray-300 px-4 text-xl select-none has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50 has-[:checked]:font-bold"
                >
                  <input
                    type="radio"
                    name={item}
                    className="h-6 w-6"
                    checked={shown[item] === m}
                    onChange={() => change(item, m)}
                  />
                  {T.minutes(m)}
                </label>
              ))}
            </div>
            <p className="text-base text-gray-600">{texts.note}</p>
          </fieldset>
        );
      })}
      <fieldset
        disabled={saving}
        className="flex flex-col gap-2 rounded-2xl bg-white px-4 py-3"
      >
        <legend className="float-left mb-2 w-full text-xl font-bold">
          {T.pickupRange.label}
        </legend>
        <div className="flex items-center gap-3">
          {(["start", "end"] as const).map((edge, i) => (
            <div key={edge} className="contents">
              {i === 1 && <span className="text-2xl">~</span>}
              <button
                type="button"
                aria-label={T.pickupRange[edge]}
                onClick={() => setKeypad(edge)}
                className="h-12 w-32 rounded-xl border-2 border-gray-300 text-2xl font-bold disabled:opacity-50"
              >
                {draft[edge]}
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={!canSaveRange}
            onClick={() =>
              save("pickupRange", { ...shown, pickupRange: draft })
            }
            className="ml-2 h-12 rounded-xl bg-blue-600 px-8 text-xl font-bold text-white disabled:opacity-40"
          >
            {T.pickupRange.save}
          </button>
        </div>
        {(rangeError ||
          !sameRange(shown.pickupRange, shown.activePickupRange)) && (
          // 두 안내를 한 줄에 나란히 두어 1024 × 768에서 스크롤 없이 들어가게 한다(창이 좁으면 줄바꿈된다).
          <div className="flex flex-wrap gap-x-6 text-base font-bold">
            {rangeError && (
              <p className="text-red-600">{T.pickupRange.errors[rangeError]}</p>
            )}
            {!sameRange(shown.pickupRange, shown.activePickupRange) && (
              <p className="text-blue-700">
                {T.pickupRange.pending(shown.pickupRange)}
              </p>
            )}
          </div>
        )}
        <p className="text-base text-gray-600">{T.pickupRange.note}</p>
      </fieldset>
      {keypad && (
        <NumberKeypad
          title={T.pickupRange[keypad]}
          value={draft[keypad]}
          onConfirm={(value) => {
            setDraft({ ...draft, [keypad]: value });
            setKeypad(null);
          }}
          onCancel={() => setKeypad(null)}
        />
      )}
      {toast && (
        <Toast
          key={toast.id}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
