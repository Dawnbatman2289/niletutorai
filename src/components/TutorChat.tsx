"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowUp, BookOpen, Loader2 } from "lucide-react";
import { parsePageCitations } from "@/features/tutor/citations";

interface TutorChatProps {
  materialId: string;
  fileId: string;
  availablePages: number[];
  onCitation: (pageNumber: number) => void;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sourcePages: number[];
}

interface StreamEvent {
  event: string;
  data: unknown;
}

function parseSseEvents(buffer: string): {
  events: StreamEvent[];
  remainder: string;
} {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const remainder = blocks.pop() ?? "";
  const events = blocks.flatMap((block) => {
    let event = "message";
    const dataLines: string[] = [];

    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return [];
    return [{ event, data: JSON.parse(dataLines.join("\n")) as unknown }];
  });

  return { events, remainder };
}

function hasMath(text: string): boolean {
  return /(?:\$\$[\s\S]*?\$\$|\$(?!\$)[^$\n]+\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\))/.test(
    text
  );
}

function MathAwareText({ text }: { text: string }) {
  const [katex, setKatex] = useState<typeof import("katex") | null>(null);
  const mathPresent = hasMath(text);

  useEffect(() => {
    if (!mathPresent || katex) return;
    let mounted = true;
    void import("katex").then((module) => {
      if (mounted) setKatex(module);
    });
    return () => {
      mounted = false;
    };
  }, [mathPresent, katex]);

  if (!katex || !mathPresent) {
    return <span className="whitespace-pre-wrap">{text}</span>;
  }

  const expressionPattern =
    /(\$\$[\s\S]+?\$\$|\$(?!\$)[^$\n]+\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\))/g;
  const segments = text.split(expressionPattern);

  return (
    <span className="whitespace-pre-wrap">
      {segments.map((segment, index) => {
        const isMath = expressionPattern.test(segment);
        expressionPattern.lastIndex = 0;
        if (!isMath) return <span key={index}>{segment}</span>;

        const displayMode = segment.startsWith("$$") || segment.startsWith("\\[");
        const expression = segment.startsWith("$$")
          ? segment.slice(2, -2)
          : segment.startsWith("\\[")
            ? segment.slice(2, -2)
            : segment.startsWith("\\(")
              ? segment.slice(2, -2)
              : segment.slice(1, -1);
        const html = katex.renderToString(expression, {
          displayMode,
          throwOnError: false,
          strict: "ignore",
        });

        return (
          <span
            key={index}
            className={displayMode ? "my-2 block overflow-x-auto" : "inline-block"}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
}

function AssistantContent({
  content,
  sourcePages,
  onCitation,
}: {
  content: string;
  sourcePages: Set<number>;
  onCitation: (pageNumber: number) => void;
}) {
  const segments = parsePageCitations(content);

  return (
    <div className="text-sm leading-6">
      {segments.map((segment, index) =>
        segment.type === "citation" ? (
          sourcePages.has(segment.pageNumber) ? (
            <button
              key={`${segment.pageNumber}-${index}`}
              type="button"
              onClick={() => onCitation(segment.pageNumber)}
              className="mx-0.5 inline-flex min-h-7 items-center rounded-full border border-sky-300 bg-sky-50 px-2 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200 dark:hover:bg-sky-900"
              aria-label={`Open source page ${segment.pageNumber}`}
            >
              Page {segment.pageNumber}
            </button>
          ) : (
            <span key={`${segment.pageNumber}-${index}`}>
              [Page {segment.pageNumber}]
            </span>
          )
        ) : (
          <MathAwareText key={index} text={segment.value} />
        )
      )}
    </div>
  );
}

export function TutorChat({
  materialId,
  fileId,
  availablePages,
  onCitation,
}: TutorChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const activeController = useRef<AbortController | null>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);

  useEffect(
    () => () => {
      activeController.current?.abort();
    },
    []
  );

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = question.trim();
    if (!prompt || busy) return;

    setError(null);
    setQuestion("");
    setBusy(true);
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: prompt,
      sourcePages: [],
    };
    const assistantMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      sourcePages: [],
    };
    const history = messages
      .filter((message) => message.content.length > 0)
      .slice(-8)
      .map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, userMessage, assistantMessage]);

    const controller = new AbortController();
    activeController.current = controller;

    try {
      const response = await fetch("/api/tutor/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ materialId, fileId, question: prompt, history }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = (await response.json()) as {
          error?: { message?: string };
        };
        throw new Error(body.error?.message ?? "Could not start tutor response.");
      }
      if (!response.body) {
        throw new Error("Tutor response stream is unavailable.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const handleEvent = (streamEvent: StreamEvent) => {
        const payload =
          typeof streamEvent.data === "object" && streamEvent.data !== null
            ? (streamEvent.data as Record<string, unknown>)
            : {};

        if (streamEvent.event === "sources" && Array.isArray(payload.pages)) {
          const safePages = payload.pages.filter(
              (page): page is number =>
                typeof page === "number" &&
                Number.isInteger(page) &&
                availablePages.includes(page)
            );
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessage.id
                ? { ...message, sourcePages: safePages }
                : message
            )
          );
        } else if (
          streamEvent.event === "token" &&
          typeof payload.text === "string"
        ) {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessage.id
                ? { ...message, content: message.content + payload.text }
                : message
            )
          );
        } else if (
          streamEvent.event === "error" &&
          typeof payload.message === "string"
        ) {
          setError(payload.message);
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessage.id && message.content.length === 0
                ? { ...message, content: "I couldn't complete this response." }
                : message
            )
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsedEvents = parseSseEvents(buffer);
        buffer = parsedEvents.remainder;
        parsedEvents.events.forEach(handleEvent);
      }

      buffer += decoder.decode();
      const finalEvents = parseSseEvents(`${buffer}\n\n`);
      finalEvents.events.forEach(handleEvent);
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(
          caught instanceof Error ? caught.message : "Tutor request failed."
        );
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessage.id && message.content.length === 0
              ? { ...message, content: "I couldn't complete this response." }
              : message
          )
        );
      }
    } finally {
      if (activeController.current === controller) {
        activeController.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <section
      aria-label="Slide-grounded tutor chat"
      className="flex min-h-[24rem] flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950"
    >
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-zinc-800">
        <BookOpen className="h-4 w-4 text-sky-600" aria-hidden="true" />
        <div>
          <h4 className="text-xs font-semibold">Ask about these slides</h4>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            Answers use this material only and cite source pages.
          </p>
        </div>
      </div>

      <div
        className="max-h-[28rem] min-h-48 flex-1 space-y-3 overflow-y-auto p-3"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {messages.length === 0 && (
          <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-zinc-700 dark:text-zinc-400">
            Ask a question about this PDF, or request an overview of its main ideas.
          </p>
        )}
        {messages.map((message) => (
          <div
            key={message.id}
            className={`max-w-[95%] rounded-xl px-3 py-2 ${
              message.role === "user"
                ? "ml-auto bg-sky-600 text-white"
                : "mr-auto border border-slate-200 bg-white text-slate-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
            }`}
          >
            {message.role === "assistant" ? (
              message.content ? (
                <AssistantContent
                  content={message.content}
                  sourcePages={new Set(message.sourcePages)}
                  onCitation={onCitation}
                />
              ) : (
                <span className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Thinking from the slides…
                </span>
              )
            ) : (
              <p className="whitespace-pre-wrap text-sm leading-6">{message.content}</p>
            )}
          </div>
        ))}
        <div ref={messageEndRef} />
      </div>

      {error && (
        <p
          role="alert"
          className="mx-3 mb-2 rounded-lg border border-rose-300 bg-rose-50 p-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200"
        >
          {error}
        </p>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-end gap-2 border-t border-slate-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <label className="sr-only" htmlFor={`tutor-question-${materialId}`}>
          Ask a question about this material
        </label>
        <textarea
          id={`tutor-question-${materialId}`}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          maxLength={2000}
          rows={2}
          placeholder="Ask a question about this PDF…"
          className="min-h-11 flex-1 resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          disabled={busy}
        />
        <button
          type="submit"
          aria-label="Send question"
          disabled={busy || question.trim().length === 0}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ArrowUp className="h-5 w-5" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
