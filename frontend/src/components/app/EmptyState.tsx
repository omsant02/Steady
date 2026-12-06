import type { ReactNode } from "react";

export function EmptyState({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <section className="mx-auto max-w-xl rounded-[20px] border border-rule bg-white p-10 text-center">
      <h1 className="text-3xl font-medium tracking-[-0.03em]">{title}</h1>
      <p className="mt-3 text-ink-soft">{body}</p>
      {children && <div className="mt-8 flex justify-center">{children}</div>}
    </section>
  );
}