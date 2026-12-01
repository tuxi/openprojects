"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col items-start gap-3 px-4 py-16">
      <h1 className="text-[18px] font-medium text-ink-900">页面暂时无法加载</h1>
      <p className="text-[13px] leading-6 text-ink-600">
        请稍后重试。如果问题持续存在，请把当前页面地址反馈给我们。
      </p>
      <button
        type="button"
        onClick={reset}
        className="border border-ink-900 bg-ink-900 px-3 py-1.5 text-[12px] text-white hover:bg-ink-700"
      >
        重试
      </button>
    </div>
  );
}
