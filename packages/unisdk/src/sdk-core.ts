import type { CmstopCallbackResult, CmstopCallbacks } from "../types/api-types";
import type { ConfigOptions, CmstopUniPlugin } from "../types/sdk-types";
import { SDK_EVENT_KEYS } from "./constants/event-keys";

class CmstopUniSdk {
  private c?: ConfigOptions = { debug: false, jsApiList: [] };
  private plugin!: CmstopUniPlugin;
  private state: 0 | 1 | 2 | 3 = 0;
  private isHarmony: boolean = false;
  private callbackMap: Map<string, CmstopCallbacks> = new Map();

  constructor() {
    try {
      // @ts-ignore
      this.plugin = uni.requireNativePlugin("UniSdkModule");
      // 判断是否为鸿蒙环境（WGT 包支持）
      try {
        // @ts-ignore
        const systemInfo = uni.getSystemInfoSync();
        // 优先使用 osName 判断（兼容性更好）
        this.isHarmony = systemInfo.osName === 'harmony';
        // 如果 osName 不可用，尝试 platform
        if (!this.isHarmony && systemInfo.platform) {
          this.isHarmony = systemInfo.platform === 'harmonyos';
        }
      } catch {
        // 降级方案：使用 plus.os.name（WGT 包中可用）
        // @ts-ignore
        this.isHarmony = typeof plus !== 'undefined' && plus.os.name === 'harmony';
      }
      this.state = 1;

      // 在鸿蒙环境下，注册原生事件监听
      if (this.isHarmony) {
        this.registerHarmonyCallbackListener();
      }
    } catch {
      this.state = 3;
      // @ts-ignore
      uni.showToast({ title: "挂载失败", duration: 1500 });
    }
  }

  config(options: ConfigOptions) {
    try {
      this.c = options;
      if (this.state === 3) {
        this.log("CmsTopSdk init error", "error");
        return;
      }
      this.state = 2;
      this.log("CmsTopSdk initialized Success");
    } catch {
      this.log("CmsTopSdk initialized failed", "error");
    }
  }

  getState() {
    return this.state;
  }

  invoke(key: string, params: any, callbacks?: CmstopCallbacks) {
    if (this.state !== 2) {
      callbacks?.fail?.("sdk not config success~");
      this.log("CmsTopSdk initialized", "error");
      return;
    }

    try {
      // 鸿蒙环境下，将回调存储到 callbackMap 中，等待通过 onNativeEventReceive 接收
      if (this.isHarmony && callbacks) {
        this.callbackMap.set(key, callbacks);
      }

      // 所有平台都使用 asyncFunc 触发 SDK
      this.plugin.asyncFunc({ key, params }, (res: CmstopCallbackResult) => {
        // 非鸿蒙环境才使用原有的回调处理逻辑
        if (!this.isHarmony) {
          this.handleCallback(key, res, callbacks);
        }
        // 鸿蒙环境不在此处处理回调，而是通过 uni.onNativeEventReceive 接收
      });
    } catch (e: any) {
      callbacks?.fail?.(e.message);
      callbacks?.complete?.(e.message);
      this.log("CmsTopSdk initialized", "error");
    }
  }

  private handleCallback(key: string, res: CmstopCallbackResult, callbacks?: CmstopCallbacks) {
    if (res.code == null) {
      callbacks?.success?.(res);
      return;
    }
    if (res.code == 0) {
      callbacks?.success?.(res.data || `Method ${key} exec success`);
    } else {
      callbacks?.fail?.(
        res.message || `Method ${key} exec fail with no reason`
      );
    }
    callbacks?.complete?.(res);
    this.log("CmsTopSdk getMessage");
  }

  /**
   * 注册鸿蒙原生事件监听器
   */
  private registerHarmonyCallbackListener() {
    // @ts-ignore
    uni.onNativeEventReceive((event: string, data?: string | any) => {
      if (event === 'harmonySdkCallback' && data) {
        let callbackData;
        try {
          callbackData = JSON.parse(data)
        } catch (e) {
          callbackData = data
        }
        // this.log(JSON.stringify(callbackData), 'harmonySdkCallback')
        const eventType = callbackData.type as string;

        // 检查 type 是否在 SDK_EVENT_KEYS 中
        // @ts-ignore
        const isValidEvent = [...SDK_EVENT_KEYS].includes(eventType);

        if (isValidEvent) {
          const callbacks = this.callbackMap.get(eventType);
          if (callbacks) {
            // 根据返回数据判断成功或失败
            if (callbackData.code === 0 || callbackData.code === undefined) {
              callbacks.success?.(callbackData.data || callbackData);
            } else {
              callbacks.fail?.(callbackData.message || `Method ${eventType} exec fail`);
            }
            callbacks.complete?.(callbackData);

            // 清除已使用的回调
            this.callbackMap.delete(eventType);

            // this.log(`Harmony callback received for ${eventType}`);
          }
        }
      } else {
        // this.log('回调失败' + 'event:' + event + ',data:' + JSON.stringify(data), '错误提示-debug')
      }
    });
  }

  private log(msg: string, type: string = "info") {
    if (this.c?.debug) {
      // @ts-ignore
      uni.showModal({
        title: type,
        content: msg,
      });
    }
  }
}

// 事件方法动态注册
SDK_EVENT_KEYS.forEach((key) => {
  // @ts-ignore
  CmstopUniSdk.prototype[key] = function (
    params: any,
    callbacks?: CmstopCallbacks
  ) {
    this.invoke(key, params, callbacks);
  };
});

export function createUniSdk() {
  if ((globalThis as any).cmstopSdk) return;
  (globalThis as any).cmstopSdk = new CmstopUniSdk();
}
