// 서버 연동을 만든다 (계획 4장). 서버 주소가 있으면 붙인 기능만 실제 API이고 나머지는 모의다.
// 모의로 남은 기능은 mocked-features.ts에 적는다.
import { createApiClient } from "../shared/api/api-client";
import { createMockAuthApi } from "../shared/api/auth";
import { createHttpAuthApi } from "../shared/api/auth-http";
import { createTransport } from "../shared/api/http";
import { createMockOrderFeed } from "../shared/api/order-feed";
import { createHttpOrderSettingsApi } from "../shared/api/order-settings-http";
import { createMockOrderBackend } from "../shared/api/orders";
import { createMockPopularApi } from "../shared/api/popular";
import { createMockSoldOutApi } from "../shared/api/soldout";
import { createMockStoreInfoApi } from "../shared/api/store-info";
import { createStoreStatusApi } from "../shared/api/store-status";
import { createHttpStoreStatusWire } from "../shared/api/store-status-http";

export function createApis(hasServer: boolean) {
  // 주문 · 실시간 연결 · 주문받기 · 주문내역, 그리고 서버 주소가 없을 때의 주문설정이 같은 모의 서버를 본다 (SPEC-order-sync 5장).
  const backend = createMockOrderBackend();
  const soldoutApi = createMockSoldOutApi();
  const server = hasServer
    ? (() => {
        const transport = createTransport();
        const apiClient = createApiClient(transport);
        return {
          apiClient,
          authApi: createHttpAuthApi(transport, apiClient),
          orderSettingsApi: createHttpOrderSettingsApi(apiClient),
          storeStatusApi: createStoreStatusApi(
            createHttpStoreStatusWire(apiClient),
          ),
        };
      })()
    : null;
  return {
    apiClient: server?.apiClient,
    authApi: server?.authApi ?? createMockAuthApi(),
    backend,
    // 주문 · 실시간 연결은 아직 모의다. 모의 사건은 신호를 당길 뿐이고 값은 서버의 답을 쓴다.
    storeStatusApi: server?.storeStatusApi ?? backend.storeStatusApi,
    orderApi: backend.api,
    orderFeed: createMockOrderFeed(backend),
    historyApi: backend.historyApi,
    // 모의 주문 서버는 자기 안의 주문설정을 계속 본다. 두 값은 맞추지 않는다 (계획 4.2).
    orderSettingsApi: server?.orderSettingsApi ?? backend.orderSettingsApi,
    storeInfoApi: createMockStoreInfoApi(),
    soldoutApi,
    // 1차 범위 밖(탭 숨김)이라 모의 목록에 넣지 않는다.
    popularApi: createMockPopularApi(soldoutApi),
  };
}
