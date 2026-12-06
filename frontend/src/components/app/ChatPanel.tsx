"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAccount } from "wagmi";
import ReactMarkdown from "react-markdown";
import { useChat } from "@/lib/useChat";
import { ConnectButton } from "@/components/app/ConnectButton";

const INTRO =
  "Hi, I’m Steady. I put your money to work inside hard risk limits and explain every move I make. Connect your wallet and we can start.";

function Bubble({ role, text }: { role: "user" | "assistant"; text: string }) {
  const mine = role === "user";
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[88%] px-4 py-3 text-[14.5px] leading-[1.55] ${
          mine
            ? "whitespace-pre-wrap rounded-[14px] rounded-br-sm bg-ink text-white"
            : "rounded-[14px] rounded-bl-sm border border-rule bg-paper text-ink"
        }`}
      >
        {mine ? (
          text
        ) : (
          <ReactMarkdown
            components={{
              p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
              ul: ({ children }) => (
                <ul className="mb-2 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>
              ),
              ol: ({ children }) => (
                <ol className="mb-2 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
              ),
              strong: ({ children }) => (
                <strong className="font-semibold text-ink">{children}</strong>
              ),
            }}
          >
            {text}
          </ReactMarkdown>
        )}
      </div>
    </div>
  );
}

export function ChatPanel() {
  const { isConnected } = useAccount();
  const { messages, busy, send, review } = useChat();
  const chips = [
    { label: "Add money", run: () => send("I'd like to add money.") },
    { label: "Withdraw", run: () => send("I'd like to withdraw.") },
    {
      label: "Why did you do that?",
      run: () => send("Why did you make your last move?"),
    },
    { label: "Review now", run: () => review() },
  ];
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  // Scroll only the chat box itself, never the page around it.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void send(text);
  }

  return (
    <section className="flex h-[560px] flex-col rounded-[20px] border border-rule bg-white lg:h-[calc(100vh-9rem)]">
      <header className="flex items-center justify-between border-b border-rule px-5 py-4">
        <h2 className="m-0 text-[15px] font-medium">Ask Steady</h2>
        <span className="font-steady-mono text-xs text-ink-muted">AI agent</span>
      </header>

      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {!isConnected ? (
          <>
            <Bubble role="assistant" text={INTRO} />
            <div className="pt-1">
              <ConnectButton />
            </div>
          </>
        ) : (
          messages.map((m, i) => <Bubble key={i} role={m.role} text={m.text} />)
        )}
        {busy && <p className="text-sm text-ink-muted">Steady is thinking...</p>}
      </div>

      {isConnected && (
        <div className="flex flex-wrap gap-2 px-4 pb-2">
          {chips.map((c) => (
            <button
              key={c.label}
              type="button"
              disabled={busy}
              onClick={() => void c.run()}
              className="min-h-10 rounded-full border border-rule px-3.5 text-[13px] text-ink-soft transition-colors hover:border-rule-strong hover:text-ink disabled:opacity-50"
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={onSubmit} className="flex gap-2 border-t border-rule p-4">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!isConnected || busy}
          aria-label="Message Steady"
          placeholder={
            isConnected ? "Tell Steady what you want to do..." : "Connect your wallet to chat"
          }
          className="min-h-11 min-w-0 flex-1 rounded-[10px] border border-rule bg-paper px-3.5 text-sm text-ink outline-none focus:border-accent disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!isConnected || busy || !draft.trim()}
          className="min-h-11 rounded-[10px] bg-ink px-5 text-sm font-medium text-white disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </section>
  );
}