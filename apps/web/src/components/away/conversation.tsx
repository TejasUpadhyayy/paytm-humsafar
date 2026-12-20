"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useId, useRef, useState } from "react";
import { Wordmark } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { api, stream } from "@/lib/api";
import { addDays, formatDate, indiaDay } from "@/lib/format";
import { hasKey, LANGUAGES, languageInfo, type Key, type Language } from "@/lib/i18n";
import { useNow, useSurface, useT, useErrorText } from "@/lib/surface";
import type { Question, Understanding } from "@/lib/types";
import { Making, type StageEvent } from "./making";
import { useVoice } from "./voice";
import { VoiceButton } from "./voice-button";

/** Things people actually say. The first is the demonstration sentence. */
const EXAMPLES: Record<Language, string[]> = {
  en: [
    "I am going to Goa for seven days from today. Ramesh will look after the shop.",
    "Away from tomorrow for 3 days. Amit can pay up to ₹10,000 a day.",
    "Family wedding next Monday, back after 5 days. Pooja will manage.",
  ],
  hi: [
    "मैं सात दिन के लिए गोवा जा रहा हूँ। रमेश दुकान संभालेगा।",
    "कल से तीन दिन बाहर हूँ। अमित रोज़ ₹10,000 तक दे सकता है।",
    "अगले सोमवार से पाँच दिन शादी में हूँ। पूजा दुकान देखेगी।",
  ],
  hinglish: [
    "Main saat din ke liye Goa jaa raha hoon. Ramesh dukaan sambhalega.",
    "Kal se teen din bahar hoon. Amit roz ₹10,000 tak de sakta hai.",
    "Agle Monday se paanch din shaadi mein hoon. Pooja dukaan dekhegi.",
  ],
  mr: [
    "मी आजपासून सात दिवस गोव्याला जातोय. रमेश दुकान सांभाळेल.",
    "उद्यापासून 3 दिवस बाहेर आहे. अमित दिवसाला ₹10,000 पर्यंत देऊ शकतो.",
    "पुढच्या सोमवारी घरी लग्न आहे, 5 दिवसांनी परत येईन. पूजा दुकान बघेल.",
  ],
  gu: [
    "હું આજથી સાત દિવસ માટે ગોવા જાઉં છું. રમેશ દુકાન સંભાળશે.",
    "કાલથી 3 દિવસ બહાર છું. અમિત રોજના ₹10,000 સુધી આપી શકે છે.",
    "આવતા સોમવારે ઘરમાં લગ્ન છે, 5 દિવસ પછી પરત આવીશ. પૂજા સંભાળી લેશે.",
  ],
  bn: [
    "আজ থেকে সাত দিনের জন্য Goa যাচ্ছি। Ramesh দোকান দেখবে।",
    "কাল থেকে 3 দিন বাইরে। Amit দিনে ₹10,000 পর্যন্ত দিতে পারবে।",
    "সামনের সোমবার বাড়িতে বিয়ে, 5 দিন পরে ফিরব। Pooja সামলাবে।",
  ],
  ta: [
    "இன்றிலிருந்து ஏழு நாள் Goa போகிறேன். Ramesh கடையைப் பார்த்துக்கொள்வார்.",
    "நாளையிலிருந்து 3 நாள் வெளியூர். Amit நாளுக்கு ₹10,000 வரை செலுத்தலாம்.",
    "அடுத்த திங்கள் குடும்பக் கல்யாணம், 5 நாள் கழித்துத் திரும்புவேன். Pooja பார்த்துக்கொள்வார்.",
  ],
  te: [
    "ఈరోజు నుంచి ఏడు రోజులు నేను Goa వెళ్తున్నా. షాప్ Ramesh చూసుకుంటారు.",
    "రేపటి నుంచి 3 రోజులు ఊళ్ళో ఉండను. Amit రోజుకి ₹10,000 వరకు చెల్లించొచ్చు.",
    "వచ్చే సోమవారం ఇంట్లో పెళ్ళి, 5 రోజుల తర్వాత వస్తా. Pooja చూసుకుంటారు.",
  ],
  kn: [
    "ನಾನು ಇವತ್ತಿನಿಂದ ಏಳು ದಿನ Goa ಗೆ ಹೋಗ್ತಿದೀನಿ. Ramesh ಅಂಗಡಿ ನೋಡ್ಕೋತಾನೆ.",
    "ನಾಳೆಯಿಂದ 3 ದಿನ ಇರಲ್ಲ. Amit ದಿನಕ್ಕೆ ₹10,000 ವರೆಗೆ ಪೇ ಮಾಡಬಹುದು.",
    "ಮುಂದಿನ ಸೋಮವಾರ ಮನೆಯವರ ಮದುವೆ, 5 ದಿನ ಆದ ಮೇಲೆ ವಾಪಸ್. Pooja ನೋಡ್ಕೋತಾಳೆ.",
  ],
};

type Answers = Partial<Record<"start_date" | "duration_days" | "delegate_id", string | number>>;

function Choice({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-control border border-white/30 bg-white/8 px-4 py-2.5 text-[0.9375rem] font-semibold transition-colors hover:border-cyan hover:bg-white/14"
    >
      {children}
    </button>
  );
}

/** Asks for the one thing the sentence left out. */
function Clarify({ heard, question, onAnswer }: { heard: Understanding; question: Question; onAnswer: (value: string | number) => void }) {
  const { t, lang } = useT();
  const today = indiaDay(new Date(useNow(60_000)));
  const dateId = useId();
  const key = `q.${question.code}`;
  const describe = (label: string, value: string | number) => {
    if (label === "days") return t("unit.days", { count: value });
    if (label === "date") return formatDate(String(value), "full", lang);
    const named = `q.${label}`;
    return hasKey(named) ? t(named) : label;
  };
  const known = [
    heard.delegate_name,
    heard.duration_days && t("unit.days", { count: heard.duration_days }),
    heard.destination,
  ].filter(Boolean);

  return (
    <motion.section
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12, transition: { duration: 0.15 } }}
      transition={{ type: "spring", bounce: 0.08, duration: 0.5 }}
      className="mt-6 w-full"
      aria-live="polite"
    >
      {known.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2">
          {known.map((fact) => (
            <li key={String(fact)} className="rounded-md bg-cyan/20 px-2.5 py-1 text-sm font-semibold text-white">
              {fact}
            </li>
          ))}
        </ul>
      )}
      <h2 className="text-xl font-extrabold leading-snug tracking-[-0.015em]">
        {hasKey(key) ? t(key, question.params) : t("q.not_understood")}
      </h2>
      <div className="mt-4 flex flex-wrap gap-2">
        {question.options.map((option) => (
          <Choice key={`${option.label}-${option.value}`} onClick={() => onAnswer(option.value)}>
            {describe(option.label, option.value)}
          </Choice>
        ))}
        {question.field === "start_date" && (
          <label
            htmlFor={dateId}
            className="relative flex cursor-pointer items-center rounded-control border border-white/30 bg-white/8 px-4 py-2.5 text-[0.9375rem] font-semibold hover:border-cyan has-focus-visible:border-cyan"
          >
            {t("q.otherDate")}
            <input
              id={dateId}
              type="date"
              min={today}
              max={addDays(today, 70)}
              onClick={(e) => e.currentTarget.showPicker?.()}
              onChange={(e) => e.target.value && onAnswer(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        )}
      </div>
    </motion.section>
  );
}

export function Conversation() {
  const { t, lang } = useT();
  const surface = useSurface();
  const router = useRouter();
  const explain = useErrorText();
  const params = useSearchParams();
  const days = Number(params.get("days")) || 0;
  const from = params.get("start");
  const [text, setText] = useState(() => params.get("say")?.slice(0, 600) ?? (days && from ? t("sim.say", { days, day: from }) : ""));
  const [chosen, setSpeech] = useState<string | null>(null);
  const speech = chosen ?? languageInfo(lang).speech;
  // English and Hindi always, plus the screen language when it is a regional one.
  const voices = LANGUAGES.filter((l) => l.code === "en" || l.code === "hi" || (l.code === lang && !["en-IN", "hi-IN"].includes(l.speech)));
  const [problem, setProblem] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [heard, setHeard] = useState<Understanding | null>(null);
  const [events, setEvents] = useState<StageEvent[] | null>(null);
  const answers = useRef<Answers>(from ? { start_date: from } : {});
  const box = useRef<HTMLTextAreaElement>(null);

  const change = useCallback((value: string) => {
    setText(value);
    setHeard(null);
    setProblem(null);
    answers.current = {};
  }, []);
  const onProblem = useCallback((key: Key) => setProblem(t(key)), [t]);
  const voice = useVoice({ lang: speech, onText: change, onProblem });

  const build = async (body: unknown) => {
    setEvents([]);
    try {
      for await (const event of stream<StageEvent>(surface, "/owner/plans", body)) setEvents((all) => [...(all ?? []), event]);
    } catch (error) {
      setEvents(null);
      setProblem(explain(error));
    }
  };

  const submit = async () => {
    if (text.trim().length < 3) {
      box.current?.focus();
      return;
    }
    voice.stop();
    setThinking(true);
    setProblem(null);
    const body = { text: text.trim(), answers: answers.current, language: lang };
    try {
      const result = await api<Understanding>(surface, "/owner/away/understand", { body });
      setHeard(result);
      if (!result.question) await build(body);
    } catch (error) {
      setProblem(explain(error));
    } finally {
      setThinking(false);
    }
  };

  const answer = (question: Question, value: string | number) => {
    if (question.field === "text") return box.current?.focus();
    answers.current = { ...answers.current, [question.field]: value };
    void submit();
  };

  const open = useCallback((id: string) => router.push(`/owner/away/${id}`), [router]);
  const question = heard?.question;

  return (
    <div data-immersive className="on-navy flex min-h-dvh flex-col bg-navy text-white">
      <header className="flex h-14 items-center justify-between px-4 sm:px-6 lg:h-20 lg:px-10">
        <Wordmark onNavy />
        <Link href="/owner" aria-label={t("do.close")} className="grid size-10 place-items-center rounded-full hover:bg-white/10">
          <X className="size-6" aria-hidden />
        </Link>
      </header>

      {events ? (
        <Making name={heard?.delegate_name ?? ""} events={events} onOpen={open} onRetry={() => setEvents(null)} />
      ) : (
        <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col px-5 pb-6 pt-4 lg:justify-center lg:pb-20 lg:pt-0">
          <h1 className="text-[2rem] font-extrabold leading-tight tracking-[-0.03em] lg:text-[2.75rem]">{t("away.ask")}</h1>
          <p className="mt-2 text-[0.9375rem] text-white/80 lg:text-base">{t("away.askSub")}</p>

          <form
            className="mt-6 flex flex-1 flex-col lg:flex-none"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="rounded-[16px] border border-white/20 bg-white/7 px-4 pb-3 pt-4 transition-colors focus-within:border-cyan">
              <textarea
                ref={box}
                value={text}
                onChange={(e) => change(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submit();
                  }
                }}
                rows={3}
                maxLength={600}
                aria-label={t("away.typeLabel")}
                placeholder={t("away.typePlace")}
                className="block w-full resize-none bg-transparent text-[1.3125rem] font-semibold leading-[1.45] outline-none placeholder:font-medium placeholder:text-white/45 lg:text-2xl"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <Segmented
                  label={t("away.speakLang")}
                  tone="navy"
                  value={speech}
                  onChange={setSpeech}
                  options={voices.map((l) => ({ value: l.speech, label: l.label }))}
                />
                <Button type="submit" look="accent" busy={thinking} disabled={text.trim().length < 3}>
                  {t(thinking ? "away.thinking" : "away.next")}
                  {!thinking && <ArrowRight className="size-[18px]" aria-hidden />}
                </Button>
              </div>
            </div>

            {problem && (
              <p role="alert" className="mt-3 rounded-control bg-white/10 px-4 py-3 text-sm font-semibold">
                {problem}
              </p>
            )}

            <AnimatePresence mode="wait" initial={false}>
              {question ? (
                <Clarify key={question.code} heard={heard} question={question} onAnswer={(value) => answer(question, value)} />
              ) : (
                <motion.div key="speak" exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="flex flex-1 flex-col">
                  <div className="mt-auto pt-8 lg:mt-0">
                    <VoiceButton
                      state={voice.state}
                      analyser={voice.analyser}
                      onStart={() => {
                        setProblem(null);
                        void voice.start();
                      }}
                      onStop={voice.stop}
                    />
                  </div>
                  <div className="mt-8">
                    <h2 className="text-[0.8125rem] font-semibold text-white/70">{t("away.examples")}</h2>
                    <ul className="mt-1 divide-y divide-white/12">
                      {EXAMPLES[lang].map((example) => (
                        <li key={example}>
                          <button
                            type="button"
                            onClick={() => {
                              change(example);
                              box.current?.focus();
                            }}
                            className="w-full py-3 text-left text-[0.9375rem] leading-snug text-white/90 hover:text-cyan"
                          >
                            {example}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </form>
        </div>
      )}
    </div>
  );
}
