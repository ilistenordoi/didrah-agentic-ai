export const apiTokenStorageKey = 'didrah.access-token.v1';

export class DidrahApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'DidrahApiError';
    this.status = status;
    this.code = code;
  }
}

interface ApiErrorBody {
  code?: unknown;
  error?: { code?: unknown; message?: unknown };
}

function errorMessage(code: string, status: number, serverMessage?: string): string {
  if (status === 503 && serverMessage === 'LLM provider is not configured') {
    return 'ارائه‌دهنده هوش مصنوعی در backend پیکربندی نشده است. تنظیمات سمت سرور را بررسی کنید.';
  }
  if (status === 503 && serverMessage === 'LLM provider request failed') {
    return 'ارتباط با ارائه‌دهنده هوش مصنوعی برقرار نشد. تنظیمات و دسترسی سرویس را بررسی کنید.';
  }
  if (status === 502 && serverMessage === 'LLM provider returned an unusable consultation response') {
    return 'پاسخ مشاوره از نظر ساختار یا ارجاع منابع معتبر نبود. پرسش را کوتاه‌تر کنید یا دوباره تلاش کنید.';
  }
  if (code === 'database_unavailable' || status === 503) {
    return 'پایگاه داده یا سرویس دیدراه در دسترس نیست. اتصال backend را بررسی کنید.';
  }
  if (status === 401) return 'برای دسترسی به پروژه، توکن ورود را در نوار بالا وارد کنید.';
  if (status === 413) return 'اندازه فایل از سقف مجاز سرور بیشتر است.';
  if (status === 415) return 'این نوع فایل پشتیبانی نمی‌شود.';
  if (code === 'validation_error' || status === 422) return 'اطلاعات ارسالی معتبر نیست. ورودی را بررسی کنید.';
  if (status === 400) return 'محتوا یا نام فایل معتبر نیست.';
  if (code === 'active_run_exists') return 'یک بررسی برای این پرسش در حال انجام است.';
  if (code === 'newer_run_available') return 'اجرای جدیدتری برای ثبت تصمیم آماده است.';
  if (code === 'conflict' || status === 409) return 'این تغییر با اطلاعات ذخیره‌شده سازگار نیست.';
  if (status === 404) return 'مورد موردنظر پیدا نشد.';
  return `ارتباط با سرویس دیدراه با خطا روبه‌رو شد (کد ${status}).`;
}

export function createApiRequest(baseUrl: string, fetcher: typeof fetch = fetch) {
  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '');

  return async function request<T>(path: string, init?: RequestInit, timeoutMs = 0): Promise<T> {
    if (!normalizedBaseUrl) {
      throw new DidrahApiError('نشانی API دیدراه تنظیم نشده است.', 0, 'configuration_error');
    }

    const headers = new Headers(init?.headers);
    headers.set('Accept', 'application/json');
    if (typeof window !== 'undefined' && !headers.has('Authorization')) {
      try {
        const token = window.sessionStorage.getItem(apiTokenStorageKey);
        if (token) headers.set('Authorization', 'Bearer ' + token);
      } catch {
        // Storage may be disabled by the browser.
      }
    }
    if (typeof init?.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const controller = timeoutMs > 0 ? new AbortController() : undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const callerSignal = init?.signal;
    const abortFromCaller = () => controller?.abort(callerSignal?.reason);
    if (controller && callerSignal) {
      if (callerSignal.aborted) abortFromCaller();
      else callerSignal.addEventListener('abort', abortFromCaller, { once: true });
    }
    const operation = async (): Promise<T> => {
      let response: Response;
      try {
        response = await fetcher(`${normalizedBaseUrl}/${path}`, {
          ...init,
          headers,
          ...(controller ? { signal: controller.signal } : {}),
          cache: 'no-store',
        });
      } catch {
        throw new DidrahApiError(
          'به backend دیدراه وصل نشدیم. از روشن بودن سرویس API و نشانی آن مطمئن شوید.',
          0,
          'connection_error',
        );
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        body = undefined;
      }

      if (!response.ok) {
        const error = body && typeof body === 'object' ? (body as ApiErrorBody).error : undefined;
        const flatCode = body && typeof body === 'object' ? (body as ApiErrorBody).code : undefined;
        const code = typeof error?.code === 'string' ? error.code
          : typeof flatCode === 'string' ? flatCode : `http_${response.status}`;
        const message = typeof error?.message === 'string' ? error.message : undefined;
        throw new DidrahApiError(errorMessage(code, response.status, message), response.status, code);
      }

      return body as T;
    };

    if (!timeoutMs || !controller) return operation();

    const timeout = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        reject(new DidrahApiError(
          'پاسخ فهرست پروژه‌ها در زمان مناسب نرسید. اتصال backend را بررسی و دوباره تلاش کنید.',
          0,
          'request_timeout',
        ));
      }, timeoutMs);
    });
    try {
      return await Promise.race([operation(), timeout]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      callerSignal?.removeEventListener('abort', abortFromCaller);
    }
  };
}
