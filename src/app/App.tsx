// 앱 최상위 화면. 실제 의존성(창 · 서버 API)을 만들어 프로그램 틀에 넘긴다.
import { lazy, Suspense, useState } from "react";
import { AppShell } from "../features/app-shell/AppShell";
import { AppShellProvider } from "../features/app-shell/AppShellContext";
import { restoreSession } from "../shared/session/restore-session";
import { createTokenStore } from "../shared/session/token-store";
import { OrderHistoryApiContext } from "../shared/api/order-history-context";
import { OrderSettingsApiContext } from "../shared/api/order-settings-context";
import { PopularApiContext } from "../shared/api/popular-context";
import { SoldOutApiContext } from "../shared/api/soldout-context";
import { StoreInfoApiContext } from "../shared/api/store-info-context";
import { OrdersProvider } from "../shared/orders/OrdersProvider";
import { createWebAudioSoundPlayer } from "../shared/sound/web-audio-player";
import { createApis } from "./create-apis";
import { WidgetSettingsProvider } from "../features/settings-widget/WidgetSettingsContext";
import { DesktopWidgetProvider } from "../features/desktop-widget/DesktopWidgetProvider";
import { createWidgetHost } from "../features/desktop-widget/widget-host";
import { PrintFormsProvider } from "../features/print-forms/PrintFormsProvider";
import { createLogApi } from "../shared/log/log-api";
import { createAppWindow } from "../shared/platform/window";
import {
  createPrinterApi,
  createPrinterSettingsStore,
} from "../shared/printer/printer-api";

// 개발 빌드에서만 불러온다. 운영 빌드는 이 조건이 거짓으로 굳어 파일이 통째로 빠진다 (T03 스펙 6장).
const DevMockPanel = import.meta.env.DEV
  ? lazy(() =>
      import("../features/dev-mock/DevMockPanel").then((m) => ({
        default: m.DevMockPanel,
      })),
    )
  : null;

// 개발 모드의 출력 미리보기 (T12 스펙 11장 C). 운영 빌드에는 들어가지 않는다.
const DevPrintPreview = import.meta.env.DEV
  ? lazy(() =>
      import("../features/dev-mock/DevPrintPreview").then((m) => ({
        default: m.DevPrintPreview,
      })),
    )
  : null;

function App() {
  // 렌더마다 새로 만들면 닫기 가로채기가 다시 등록되므로 한 번만 만든다.
  const [windowApi] = useState(createAppWindow);
  // 서버 연동도 한 번만 만든다.
  const [apis] = useState(() => createApis(__POS_HAS_SERVER__));
  const {
    apiClient,
    authApi,
    backend,
    storeStatusApi,
    orderApi,
    orderFeed,
    historyApi,
    orderSettingsApi,
    storeInfoApi,
    soldoutApi,
    popularApi,
  } = apis;
  // 소리 파일이 없어 코드로 만든 소리를 낸다 (T06 스펙 11장 A).
  const [sound] = useState(() => createWebAudioSoundPlayer());
  const [widgetHost] = useState(createWidgetHost);
  const [tokenStore] = useState(createTokenStore);
  const [printerApi] = useState(createPrinterApi);
  const [printerSettingsStore] = useState(createPrinterSettingsStore);
  const [logApi] = useState(createLogApi);

  return (
    <AppShellProvider
      windowApi={windowApi}
      storeStatusApi={storeStatusApi}
      authApi={authApi}
      apiClient={apiClient}
      sound={sound}
      tokenStore={tokenStore}
      printerApi={printerApi}
      printerSettingsStore={printerSettingsStore}
      logApi={logApi}
      restoreSession={() => restoreSession(authApi, tokenStore)}
      initialSession={null}
    >
      <OrdersProvider
        orderApi={orderApi}
        orderFeed={orderFeed}
        storeStatusApi={storeStatusApi}
        sound={sound}
      >
        <WidgetSettingsProvider sound={sound}>
          <PrintFormsProvider>
            <DesktopWidgetProvider host={widgetHost}>
              <OrderHistoryApiContext.Provider value={historyApi}>
                <StoreInfoApiContext.Provider value={storeInfoApi}>
                  <SoldOutApiContext.Provider value={soldoutApi}>
                    <PopularApiContext.Provider value={popularApi}>
                      <OrderSettingsApiContext.Provider
                        value={orderSettingsApi}
                      >
                        <AppShell />
                      </OrderSettingsApiContext.Provider>
                    </PopularApiContext.Provider>
                  </SoldOutApiContext.Provider>
                </StoreInfoApiContext.Provider>
              </OrderHistoryApiContext.Provider>
            </DesktopWidgetProvider>
          </PrintFormsProvider>
        </WidgetSettingsProvider>
      </OrdersProvider>
      {DevPrintPreview && (
        <Suspense fallback={null}>
          <DevPrintPreview />
        </Suspense>
      )}
      {DevMockPanel && (
        <Suspense fallback={null}>
          <DevMockPanel dev={backend.dev} />
        </Suspense>
      )}
    </AppShellProvider>
  );
}

export default App;
